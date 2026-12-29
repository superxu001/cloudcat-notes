use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

use crate::db;
use crate::AppState;

pub const MCP_SERVER_NAME: &str = "cloudcat-notes";
pub const MCP_SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct McpConfig {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
    pub allow_write: bool,
}

impl Default for McpConfig {
    fn default() -> Self {
        Self { enabled: false, port: 37821, token: String::new(), allow_write: false }
    }
}

pub fn config_path(data_dir: &Path) -> PathBuf {
    data_dir.join("mcp-config.json")
}

pub fn load_config(data_dir: &Path) -> McpConfig {
    let p = config_path(data_dir);
    std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str::<McpConfig>(&s).ok())
        .map(|mut c| {
            if c.port == 0 { c.port = 37821; }
            c
        })
        .unwrap_or_default()
}

pub fn save_config(data_dir: &Path, cfg: &McpConfig) -> Result<(), String> {
    let p = config_path(data_dir);
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建 MCP 配置目录失败：{e}"))?;
    }
    let s = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    let tmp = p.with_extension("json.tmp");
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts.open(&tmp).map_err(|e| format!("写入 MCP 配置失败：{e}"))?;
        f.write_all(s.as_bytes()).map_err(|e| format!("写入 MCP 配置失败：{e}"))?;
        f.sync_all().ok();
    }
    std::fs::rename(&tmp, &p).map_err(|e| format!("保存 MCP 配置失败：{e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub fn gen_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seed = format!("cloudcat-mcp:{}:{}:{}", nanos, std::process::id(), std::thread::current().name().unwrap_or("mcp"));
    let mut h = Sha256::new();
    h.update(seed.as_bytes());
    let digest = h.finalize();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&digest[..24])
}

pub fn is_write_tool(name: &str) -> bool {
    matches!(name, "create_note" | "update_note" | "update_note_meta" | "create_contact" | "update_contact" | "create_todo" | "update_todo" | "create_event")
}

/* ---------------- 前端请求/响应桥 ---------------- */

pub struct McpPending {
    next: AtomicU64,
    waiters: Mutex<HashMap<String, SyncSender<Value>>>,
}

impl McpPending {
    pub fn new() -> Self {
        Self { next: AtomicU64::new(1), waiters: Mutex::new(HashMap::new()) }
    }

    pub fn call(&self, app: &AppHandle, name: &str, arguments: &Value, timeout: Duration) -> Result<Value, String> {
        let seq = self.next.fetch_add(1, Ordering::Relaxed);
        let id = format!("mcp-{}-{}", chrono::Utc::now().timestamp_millis(), seq);
        let (tx, rx) = mpsc::sync_channel::<Value>(1);
        {
            let mut map = self.waiters.lock().map_err(|_| "MCP 桥接锁异常".to_string())?;
            map.insert(id.clone(), tx);
        }
        let payload = json!({ "id": id, "name": name, "arguments": arguments });
        if let Err(e) = app.emit("mcp-tool-call", payload) {
            if let Ok(mut map) = self.waiters.lock() { map.remove(&id); }
            return Err(format!("通知前端执行工具失败：{e}"));
        }
        match rx.recv_timeout(timeout) {
            Ok(v) => Ok(v),
            Err(_) => {
                if let Ok(mut map) = self.waiters.lock() { map.remove(&id); }
                Err("请求超时：云猫笔记窗口未响应。请确认云猫笔记已启动且主界面已加载后重试".to_string())
            }
        }
    }

    pub fn resolve(&self, id: &str, result: Value) -> bool {
        let tx = self.waiters.lock().ok().and_then(|mut map| map.remove(id));
        match tx {
            Some(tx) => tx.send(result).is_ok(),
            None => false,
        }
    }
}

/* ---------------- 工具定义 ---------------- */

pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "search_notes",
            "description": "搜索云猫笔记中未删除的笔记（标题、正文纯文本、标签）。只读；返回笔记 id、标题、所属知识库/文件夹、标签、更新时间与摘要。需要正文全文时再调用 get_note。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "搜索关键词；可留空以按筛选条件列出笔记" },
                    "kb_id": { "type": "string", "description": "限定知识库 ID；不传则搜索全部知识库，ID 可由 list_knowledge_bases 获取" },
                    "folder_id": { "type": "string", "description": "限定文件夹 ID；传 \"root\" 表示仅未分组/根目录" },
                    "tag": { "type": "string", "description": "限定标签名（精确匹配）" },
                    "starred": { "type": "boolean", "description": "true 只返回收藏笔记；false 只返回未收藏笔记" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 20, "description": "返回数量上限，默认 20" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "get_note",
            "description": "读取一篇云猫笔记的标题、知识库/文件夹、标签、创建/更新时间以及正文（Markdown）。只读。思维笔记/画板类型会返回类型提示而不返回不可编辑的二进制结构。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "笔记 ID" },
                    "max_chars": { "type": "integer", "minimum": 500, "maximum": 100000, "default": 20000, "description": "正文最多返回的字符数，默认 20000；超出会截断并提示" }
                },
                "required": ["id"]
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "create_note",
            "description": "在云猫笔记中新建一篇普通笔记。需要写入权限。正文使用 Markdown；不传 kb_id 时默认写入预置知识库「个人」（若不存在则取第一个知识库）。返回新笔记 id 及保存结果。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "笔记标题" },
                    "content_markdown": { "type": "string", "description": "Markdown 正文；可留空" },
                    "kb_id": { "type": "string", "description": "目标知识库 ID；不传默认个人知识库" },
                    "folder_id": { "type": "string", "description": "目标文件夹 ID；不传放根目录；必须属于目标知识库" },
                    "tags": { "type": "array", "items": { "type": "string" }, "description": "标签列表" },
                    "starred": { "type": "boolean", "description": "是否收藏，默认 false" }
                },
                "required": ["title"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false }
        }),
        json!({
            "name": "update_note",
            "description": "更新一篇普通笔记的标题和/或正文（Markdown）。需要写入权限。默认替换正文；也支持 append（追加到末尾）/ prepend（插到开头），追加/插入会直接拼接在原富文本 HTML 之后/之前，不会破坏原有图片、表格和样式。若原正文含图片/表格/附件等富文本块，replace 会被拒绝（NOTE_HAS_RICH_BLOCKS），请改用 append/prepend。建议传入 expected_updated_at（读取时的 updated_at 毫秒值）防止覆盖用户刚做的修改；若用户正在编辑同一篇笔记，会先保存当前编辑器内容再校验。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "笔记 ID" },
                    "title": { "type": "string", "description": "新标题；不传则不修改" },
                    "content_markdown": { "type": "string", "description": "新的 Markdown 正文" },
                    "mode": { "type": "string", "enum": ["replace", "append", "prepend"], "default": "replace", "description": "正文修改方式" },
                    "expected_updated_at": { "type": "integer", "description": "可选：读取笔记时返回的 updated_at（毫秒）；不一致则返回 NOTE_CONFLICT 而不覆盖" }
                },
                "required": ["id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": false }
        }),
        json!({
            "name": "update_note_meta",
            "description": "调整笔记的归属与标记：移动到其他文件夹或知识库、设置标签、收藏、置顶。需要写入权限。folder_id 传 null 表示移到根目录；tags 传数组会整体替换原标签；不传的字段保持不变。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "笔记 ID" },
                    "kb_id": { "type": "string", "description": "目标知识库 ID（跨库移动时同时传 folder_id=null 或对应库的文件夹）" },
                    "folder_id": { "type": ["string", "null"], "description": "目标文件夹 ID，或 null 表示根目录" },
                    "tags": { "type": "array", "items": { "type": "string" }, "description": "替换后的标签列表" },
                    "starred": { "type": "boolean", "description": "是否收藏" },
                    "pinned": { "type": "boolean", "description": "是否置顶" }
                },
                "required": ["id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_contacts",
            "description": "列出或搜索云猫笔记联系人（通讯录），可按姓名、职位、部门、公司、电话、邮箱、备注、标签关键词筛选。只读；新增或修改联系人前先用它确认是否已存在，避免重复录入。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "关键词；留空返回全部联系人" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 1000, "default": 200, "description": "返回数量上限，默认 200" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "create_contact",
            "description": "在云猫笔记通讯录中新建一位联系人。需要写入权限。会先保存到联系人模块并同步到主程序联系人档案；按姓名去重，若同名联系人已存在会返回 CONTACT_EXISTS，请改用 update_contact 更新。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "姓名（必填，唯一）" },
                    "role": { "type": "string", "description": "职位/角色" },
                    "dept": { "type": "string", "description": "部门" },
                    "company": { "type": "string", "description": "公司" },
                    "phone": { "type": "string", "description": "手机号" },
                    "email": { "type": "string", "description": "邮箱" },
                    "tags": { "type": "array", "items": { "type": "string" }, "description": "标签列表" },
                    "favorite": { "type": "boolean", "description": "是否设为常用，默认 false" },
                    "note": { "type": "string", "description": "备注" }
                },
                "required": ["name"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false }
        }),
        json!({
            "name": "update_contact",
            "description": "更新云猫笔记中已有联系人的信息（按 id 或姓名查找，不修改姓名、不删除联系人）。需要写入权限。只传要修改的字段；tags 传数组会整体替换标签。找不到返回 CONTACT_NOT_FOUND。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "联系人 ID；与 name 二选一即可" },
                    "name": { "type": "string", "description": "联系人姓名（按姓名精确查找）" },
                    "role": { "type": "string", "description": "职位/角色" },
                    "dept": { "type": "string", "description": "部门" },
                    "company": { "type": "string", "description": "公司" },
                    "phone": { "type": "string", "description": "手机号" },
                    "email": { "type": "string", "description": "邮箱" },
                    "tags": { "type": "array", "items": { "type": "string" }, "description": "替换后的标签列表" },
                    "favorite": { "type": "boolean", "description": "是否设为常用" },
                    "note": { "type": "string", "description": "备注" }
                }
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_knowledge_bases",
            "description": "列出云猫笔记中的全部知识库（ID、名称、简介、是否预置、文档数、文件夹数）。只读。",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_folder_tree",
            "description": "列出指定知识库（或不传则全部知识库）的文件夹树与目录结构，保持电脑端顺序；可选返回每个目录下的笔记标题与 ID。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "kb_id": { "type": "string", "description": "知识库 ID；不传则返回全部知识库" },
                    "include_docs": { "type": "boolean", "default": true, "description": "是否在目录树中包含笔记条目" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_tags",
            "description": "列出全部标签及每个标签对应的未删除笔记数量；可按知识库筛选。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "kb_id": { "type": "string", "description": "限定知识库 ID；不传统计全部知识库" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_todos",
            "description": "查询待办任务（待办模块 v2），可按状态、清单、到期日期、优先级、标签、关键词筛选。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "status": { "type": "string", "enum": ["open", "done", "all"], "default": "open", "description": "完成状态：默认只看未完成" },
                    "list_id": { "type": "string", "description": "清单 ID；不传则全部清单" },
                    "list_name": { "type": "string", "description": "清单名称（当不知道 ID 时可用名称查找）" },
                    "due_from": { "type": "string", "description": "到期日期下界，YYYY-MM-DD" },
                    "due_to": { "type": "string", "description": "到期日期上界，YYYY-MM-DD" },
                    "priority": { "type": "integer", "enum": [0, 1, 2, 3], "description": "0 无 / 1 低 / 2 中 / 3 高" },
                    "tag": { "type": "string", "description": "标签名（精确匹配）" },
                    "query": { "type": "string", "description": "标题/备注关键词" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 100 }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "create_todo",
            "description": "在待办模块创建一条任务。需要写入权限。可指定清单（list_id 或 list_name，不传默认收集箱）、到期时间、优先级、标签、子任务。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "任务标题" },
                    "notes": { "type": "string", "description": "备注/描述（支持 Markdown）" },
                    "list_id": { "type": "string", "description": "清单 ID" },
                    "list_name": { "type": "string", "description": "清单名称（如 工作、收集箱）" },
                    "due": { "type": ["string", "null"], "description": "到期时间：YYYY-MM-DD 或 YYYY-MM-DDTHH:mm（本地时间）" },
                    "priority": { "type": "integer", "enum": [0, 1, 2, 3], "default": 0, "description": "0 无 / 1 低 / 2 中 / 3 高" },
                    "tags": { "type": "array", "items": { "type": "string" } },
                    "subtasks": { "type": "array", "items": { "type": "string" }, "description": "子任务标题列表" }
                },
                "required": ["title"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false }
        }),
        json!({
            "name": "update_todo",
            "description": "更新待办任务：修改标题、备注、完成状态、到期时间、优先级、所属清单或标签。需要写入权限。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "待办任务 ID" },
                    "title": { "type": "string" },
                    "notes": { "type": "string" },
                    "done": { "type": "boolean", "description": "true 完成 / false 重新打开" },
                    "due": { "type": ["string", "null"], "description": "新的到期时间，或 null 清除" },
                    "priority": { "type": "integer", "enum": [0, 1, 2, 3] },
                    "list_id": { "type": "string" },
                    "tags": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "list_events",
            "description": "查询本地日程（不包含只读的外部日历订阅源），按时间范围与关键词筛选。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "from": { "type": "string", "description": "开始日期 YYYY-MM-DD，默认今天" },
                    "to": { "type": "string", "description": "结束日期 YYYY-MM-DD（含当天），默认 from 后 7 天" },
                    "query": { "type": "string", "description": "关键词（标题/地点/备注）" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 100 }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "create_event",
            "description": "在本地日程中创建一条日程。需要写入权限。start/end 使用本地时间格式 YYYY-MM-DD HH:mm（全天用 YYYY-MM-DD）。只创建本地日程，不修改外部订阅日历。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "日程标题" },
                    "start": { "type": "string", "description": "开始时间 YYYY-MM-DD HH:mm，或全天日期 YYYY-MM-DD" },
                    "end": { "type": "string", "description": "结束时间 YYYY-MM-DD HH:mm；不传则非全天默认 1 小时，全天与开始同一天" },
                    "all_day": { "type": "boolean", "default": false },
                    "place": { "type": "string", "description": "地点或会议链接" },
                    "note": { "type": "string", "description": "备注" },
                    "color": { "type": "string", "description": "颜色十六进制，可选" },
                    "doc_ids": { "type": "array", "items": { "type": "string" }, "description": "关联笔记 ID" },
                    "contacts": { "type": "array", "items": { "type": "string" }, "description": "参与人姓名" }
                },
                "required": ["title", "start"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false }
        }),
        json!({
            "name": "get_daily_brief",
            "description": "生成某一天的简报：当天的本地日程、到期/逾期的未完成待办、最近更新的笔记。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "date": { "type": "string", "description": "日期 YYYY-MM-DD，默认今天" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
        json!({
            "name": "get_weekly_brief",
            "description": "生成一周的简报：起止日期内的本地日程与到期待办、这段时间更新的笔记，以及当前逾期未完成待办。只读。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "start_date": { "type": "string", "description": "起始日期 YYYY-MM-DD，默认今天" },
                    "days": { "type": "integer", "minimum": 1, "maximum": 14, "default": 7, "description": "覆盖天数，默认 7 天" }
                }
            },
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true }
        }),
    ]
}

/* ---------------- 服务端 ---------------- */

pub struct McpHandle {
    pub port: u16,
    pub token: String,
    stop: Arc<AtomicBool>,
    join: Option<std::thread::JoinHandle<()>>,
}

impl Drop for McpHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(j) = self.join.take() {
            let _ = j.join();
        }
    }
}

pub fn start_server(
    app: AppHandle,
    requested_port: u16,
    token: String,
    allow_write: Arc<AtomicBool>,
) -> Result<(McpHandle, u16), String> {
    let mut listener: Option<TcpListener> = None;
    let mut bound_port = requested_port;
    let mut candidates: Vec<u16> = Vec::new();
    let base = if requested_port == 0 { 37821 } else { requested_port };
    for i in 0..16u16 {
        if let Some(p) = base.checked_add(i) {
            if p >= 1024 { candidates.push(p); }
        }
    }
    candidates.push(0); // 最后让系统分配一个空闲端口
    let mut last_err = String::new();
    for p in candidates {
        match TcpListener::bind(("127.0.0.1", p)) {
            Ok(l) => {
                bound_port = l.local_addr().map(|a| a.port()).unwrap_or(p);
                listener = Some(l);
                break;
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    let listener = listener.ok_or_else(|| format!("启动 MCP 服务失败：{last_err}"))?;
    listener.set_nonblocking(true).map_err(|e| format!("MCP 服务监听失败：{e}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let app_thread = app.clone();
    let token_thread = token.clone();
    let allow_thread = allow_write;
    let join = std::thread::Builder::new()
        .name("cloudcat-mcp".into())
        .spawn(move || {
            loop {
                if stop_thread.load(Ordering::Relaxed) { break; }
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let app_c = app_thread.clone();
                        let tok = token_thread.clone();
                        let allow = allow_thread.clone();
                        let _ = std::thread::Builder::new()
                            .name("cloudcat-mcp-conn".into())
                            .spawn(move || {
                                let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
                                let _ = stream.set_write_timeout(Some(Duration::from_secs(90)));
                                let _ = stream.set_nodelay(true);
                                let _ = handle_connection(&mut stream, &app_c, &tok, &allow);
                            });
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(60));
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(120)),
                }
            }
        })
        .map_err(|e| format!("启动 MCP 线程失败：{e}"))?;
    Ok((McpHandle { port: bound_port, token, stop, join: Some(join) }, bound_port))
}

#[derive(Clone)]
struct HttpRequest {
    method: String,
    path: String,
    headers: String,
    body: Vec<u8>,
}

fn header_value(headers: &str, name: &str) -> Option<String> {
    for line in headers.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case(name) {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

fn read_request(stream: &mut TcpStream) -> Result<Option<HttpRequest>, String> {
    let mut buf = [0u8; 8192];
    let mut req = Vec::new();
    let head_end;
    loop {
        match stream.read(&mut buf) {
            Ok(0) => return Ok(None),
            Ok(n) => {
                req.extend_from_slice(&buf[..n]);
                if let Some(pos) = req.windows(4).position(|w| w == b"\r\n\r\n") {
                    head_end = pos + 4;
                    break;
                }
                if req.len() > 64 * 1024 { return Err("请求头过大".into()); }
            }
            Err(e) => return Err(format!("读取请求失败：{e}")),
        }
    }
    let head = String::from_utf8_lossy(&req[..head_end]).to_string();
    let content_length = header_value(&head, "content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > 4 * 1024 * 1024 {
        return Err("请求体过大".into());
    }
    let mut body = req[head_end..].to_vec();
    while body.len() < content_length {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => body.extend_from_slice(&buf[..n]),
            Err(e) => return Err(format!("读取请求体失败：{e}")),
        }
    }
    body.truncate(content_length);
    let first = head.lines().next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/");
    let path = target.split('?').next().unwrap_or(target).to_string();
    Ok(Some(HttpRequest { method, path, headers: head, body }))
}

fn write_response(stream: &mut TcpStream, code: u16, content_type: &str, body: &[u8], extra: &[(&str, &str)]) {
    let reason = match code {
        200 => "OK",
        202 => "Accepted",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        405 => "Method Not Allowed",
        500 => "Internal Server Error",
        _ => "OK",
    };
    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
        code, reason, content_type, body.len()
    );
    for (k, v) in extra {
        head.push_str(&format!("{}: {}\r\n", k, v));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn write_json(stream: &mut TcpStream, code: u16, val: &Value, extra: &[(&str, &str)]) {
    let body = serde_json::to_vec(val).unwrap_or_else(|_| b"{}".to_vec());
    write_response(stream, code, "application/json; charset=utf-8", &body, extra);
}

fn check_auth(req: &HttpRequest, token: &str) -> bool {
    let Some(v) = header_value(&req.headers, "authorization") else { return false; };
    let v = v.trim();
    let Some(got) = v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")) else { return false; };
    got.trim() == token
}

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_err(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn tool_error_result(code: &str, message: &str) -> Value {
    json!({
        "content": [{ "type": "text", "text": format!("{code}: {message}") }],
        "isError": true
    })
}

fn log_call(app: &AppHandle, tool: &str, ok: bool, elapsed_ms: u128, summary: String) {
    let log = { app.state::<AppState>().mcp_log.clone() };
    let Ok(mut q) = log.lock() else { return; };
    q.push_back(json!({
        "time": chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        "tool": tool,
        "ok": ok,
        "ms": elapsed_ms as u64,
        "summary": summary,
    }));
    while q.len() > 50 { q.pop_front(); }
}

fn arg_summary(args: &Value) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(o) = args.as_object() {
        for (k, v) in o {
            let val = match v {
                Value::String(s) => {
                    let t: String = s.chars().take(24).collect();
                    if s.chars().count() > 24 { format!("{t}…") } else { t }
                }
                Value::Bool(b) => b.to_string(),
                Value::Number(n) => n.to_string(),
                Value::Null => "null".into(),
                Value::Array(a) => format!("[{}]", a.len()),
                Value::Object(_) => "{…}".into(),
            };
            parts.push(format!("{k}={val}"));
            if parts.len() >= 5 { break; }
        }
    }
    let s = parts.join(", ");
    if s.chars().count() > 160 { s.chars().take(160).collect::<String>() + "…" } else { s }
}

fn ensure_write_snapshot(app: &AppHandle) -> Result<Option<String>, String> {
    let st = app.state::<AppState>();
    if st.mcp_snapshot_done.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let _guard = st.mcp_snapshot_lock.lock().map_err(|_| "快照锁异常".to_string())?;
    if st.mcp_snapshot_done.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let dir = st.data_dir.join("mcp-backups");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建 MCP 快照目录失败：{e}"))?;
    let name = format!("cloudcat-before-mcp-{}.db", chrono::Local::now().format("%Y%m%d-%H%M%S-%3f"));
    let dest = dir.join(&name);
    {
        let conn = st.conn.lock().map_err(|_| "数据库锁异常，无法创建快照".to_string())?;
        db::snapshot(&conn, &dest).map_err(|e| format!("写前数据库快照失败，已中止写入：{e}"))?;
    }
    // 只保留最近 10 个 MCP 写前快照
    if let Ok(rd) = std::fs::read_dir(&dir) {
        let mut files: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|x| x.path()))
            .filter(|p| p.file_name().and_then(|n| n.to_str()).map(|n| n.starts_with("cloudcat-before-mcp-") && n.ends_with(".db")).unwrap_or(false))
            .collect();
        files.sort();
        while files.len() > 10 {
            if let Some(old) = files.first().cloned() {
                let _ = std::fs::remove_file(old);
                files.remove(0);
            } else { break; }
        }
    }
    st.mcp_snapshot_done.store(true, Ordering::SeqCst);
    Ok(Some(dest.to_string_lossy().to_string()))
}

fn handle_tool_call(
    app: &AppHandle,
    allow_write: &Arc<AtomicBool>,
    params: &Value,
) -> Result<Value, (i64, String)> {
    let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
    let defs = tool_definitions();
    let known = defs.iter().any(|t| t.get("name").and_then(|v| v.as_str()) == Some(name.as_str()));
    if !known {
        return Err((-32602, format!("未知工具：{name}")));
    }
    let started = std::time::Instant::now();
    let write = is_write_tool(&name);
    if write {
        if !allow_write.load(Ordering::Relaxed) {
            let msg = "当前云猫笔记未开启 MCP 写入权限。请让用户在「设置 → 功能 → MCP 服务」中打开「允许写入」后再试。";
            log_call(app, &name, false, started.elapsed().as_millis(), format!("{} → WRITE_DISABLED", arg_summary(&args)));
            return Ok(tool_error_result("WRITE_DISABLED", msg));
        }
        match ensure_write_snapshot(app) {
            Ok(_) => { }
            Err(e) => {
                log_call(app, &name, false, started.elapsed().as_millis(), format!("{} → SNAPSHOT_FAILED", arg_summary(&args)));
                return Ok(tool_error_result("MCP_SNAPSHOT_FAILED", &e));
            }
        }
    }
    let pending = app.state::<AppState>().mcp_pending.clone();
    let result = match pending.call(app, &name, &args, Duration::from_secs(45)) {
        Ok(v) => v,
        Err(e) => tool_error_result("MCP_BRIDGE_ERROR", &e),
    };
    let is_err = result.get("isError").and_then(|v| v.as_bool()).unwrap_or(false);
    let summary = arg_summary(&args);
    log_call(app, &name, !is_err, started.elapsed().as_millis(), summary);
    Ok(result)
}

fn handle_connection(
    stream: &mut TcpStream,
    app: &AppHandle,
    token: &str,
    allow_write: &Arc<AtomicBool>,
) -> Result<(), String> {
    let req = match read_request(stream) {
        Ok(Some(r)) => r,
        Ok(None) => return Ok(()),
        Err(e) => {
            write_json(stream, 400, &json!({"error": e}), &[]);
            return Ok(());
        }
    };
    if req.method == "OPTIONS" {
        write_response(stream, 204, "text/plain; charset=utf-8", b"", &[]);
        return Ok(());
    }
    if req.path != "/mcp" {
        write_json(stream, 404, &json!({"error": "not found; MCP endpoint is /mcp"}), &[]);
        return Ok(());
    }
    if !check_auth(&req, token) {
        write_json(stream, 401, &json!({"error": "unauthorized: invalid or missing Bearer token"}), &[("WWW-Authenticate", "Bearer")]);
        return Ok(());
    }
    if req.method == "DELETE" {
        write_response(stream, 204, "text/plain; charset=utf-8", b"", &[]);
        return Ok(());
    }
    if req.method != "POST" {
        write_json(stream, 405, &json!({"error": "method not allowed; use POST /mcp"}), &[("Allow", "POST, DELETE")]);
        return Ok(());
    }
    let body: Value = match serde_json::from_slice(&req.body) {
        Ok(v) => v,
        Err(e) => {
            let resp = rpc_err(Value::Null, -32700, &format!("Parse error: {e}"));
            write_json(stream, 400, &resp, &[]);
            return Ok(());
        }
    };
    // 支持 JSON-RPC 批量数组（简单逐条处理）
    if let Some(arr) = body.as_array() {
        let mut outs = Vec::new();
        for item in arr {
            let has_id = item.get("id").is_some();
            if let Some(resp) = process_jsonrpc(app, allow_write, item) {
                outs.push(resp);
            } else if !has_id { /* notification */ }
        }
        if outs.is_empty() {
            write_response(stream, 202, "application/json; charset=utf-8", b"", &[]);
        } else {
            write_json(stream, 200, &Value::Array(outs), &[]);
        }
        return Ok(());
    }
    let is_notification = body.get("id").is_none();
    match process_jsonrpc(app, allow_write, &body) {
        Some(resp) => {
            // 协议错误（id 为 null 的 parse/invalid request）仍返回 200 JSON-RPC
            let code = if resp.get("error").is_some() && body.get("method").is_none() { 400 } else { 200 };
            write_json(stream, code, &resp, &[]);
        }
        None => {
            let _ = is_notification;
            write_response(stream, 202, "application/json; charset=utf-8", b"", &[]);
        }
    }
    Ok(())
}

fn process_jsonrpc(app: &AppHandle, allow_write: &Arc<AtomicBool>, req: &Value) -> Option<Value> {
    process_jsonrpc_with(req, |params| handle_tool_call(app, allow_write, params))
}

fn process_jsonrpc_with<F>(req: &Value, mut call_tool: F) -> Option<Value>
where
    F: FnMut(&Value) -> Result<Value, (i64, String)>,
{
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let id = req.get("id").cloned();
    // 通知（没有 id）不需要回复
    if id.is_none() {
        return None;
    }
    let id = id.unwrap_or(Value::Null);
    if method.is_empty() {
        return Some(rpc_err(id, -32600, "Invalid Request: missing method"));
    }
    match method {
        "initialize" => {
            let requested = req.pointer("/params/protocolVersion").and_then(|v| v.as_str()).unwrap_or("2025-06-18");
            let protocol = if requested.is_empty() { "2025-06-18" } else { requested };
            Some(rpc_ok(id, json!({
                "protocolVersion": protocol,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": MCP_SERVER_NAME, "version": MCP_SERVER_VERSION },
                "instructions": "云猫笔记本地笔记/待办/日程 MCP 服务。默认只读；写操作需要在云猫笔记设置 → 功能 → MCP 服务 中允许。请优先用 id 精确操作，删除类操作不开放。"
            })))
        }
        "ping" => Some(rpc_ok(id, json!({}))),
        "tools/list" => Some(rpc_ok(id, json!({ "tools": tool_definitions() }))),
        "tools/call" => {
            let params = req.get("params").cloned().unwrap_or_else(|| json!({}));
            match call_tool(&params) {
                Ok(result) => Some(rpc_ok(id, result)),
                Err((code, msg)) => Some(rpc_err(id, code, &msg)),
            }
        }
        "resources/list" => Some(rpc_ok(id, json!({ "resources": [] }))),
        "prompts/list" => Some(rpc_ok(id, json!({ "prompts": [] }))),
        _ => Some(rpc_err(id, -32601, &format!("Method not found: {method}"))),
    }
}

/* ---------------- stdio 桥 ---------------- */

pub fn resolve_data_dir_fallback() -> PathBuf {
    if let Ok(v) = std::env::var("CLOUDCAT_DATA_DIR") {
        if !v.trim().is_empty() { return PathBuf::from(v); }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join("Library/Application Support/com.cloudcat.notes");
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            return PathBuf::from(appdata).join("com.cloudcat.notes");
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            if !xdg.trim().is_empty() { return PathBuf::from(xdg).join("com.cloudcat.notes"); }
        }
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(".local/share/com.cloudcat.notes");
        }
    }
    PathBuf::from(".").join("com.cloudcat.notes")
}

struct StdioHttpResult {
    status: u16,
    body: Vec<u8>,
}

fn http_post_mcp(port: u16, token: &str, body: &[u8]) -> Result<StdioHttpResult, String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| format!("连接 MCP 服务失败：{e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));
    let head = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nAccept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        port, token, body.len()
    );
    stream.write_all(head.as_bytes()).map_err(|e| format!("发送 MCP 请求失败：{e}"))?;
    stream.write_all(body).map_err(|e| format!("发送 MCP 请求失败：{e}"))?;
    stream.flush().ok();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|e| format!("读取 MCP 响应失败：{e}"))?;
    let pos = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or_else(|| "MCP 响应格式异常".to_string())?;
    let head_txt = String::from_utf8_lossy(&raw[..pos]).to_string();
    let status = head_txt.lines().next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(0);
    let body_out = raw[pos + 4..].to_vec();
    Ok(StdioHttpResult { status, body: body_out })
}

fn bridge_error_response(req: &Value, code: i64, message: &str) -> Option<Value> {
    req.get("id").cloned().map(|id| rpc_err(id, code, message))
}

fn emit_json_line(v: &Value) {
    if let Ok(s) = serde_json::to_string(v) {
        let mut out = std::io::stdout();
        let _ = out.write_all(s.as_bytes());
        let _ = out.write_all(b"\n");
        let _ = out.flush();
    }
}

pub fn run_stdio_bridge() -> i32 {
    let data_dir = resolve_data_dir_fallback();
    let cfg = load_config(&data_dir);
    let stdin = std::io::stdin();
    let mut line = String::new();
    loop {
        line.clear();
        match stdin.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                let t = line.trim();
                if t.is_empty() { continue; }
                let req: Value = match serde_json::from_str(t) {
                    Ok(v) => v,
                    Err(e) => {
                        emit_json_line(&rpc_err(Value::Null, -32700, &format!("Parse error: {e}")));
                        continue;
                    }
                };
                if !cfg.enabled || cfg.token.trim().is_empty() {
                    if let Some(resp) = bridge_error_response(&req, -32000, "云猫笔记 MCP 服务未开启：请先打开云猫笔记 → 设置 → 功能 → MCP 服务，开启开关后再试。") {
                        emit_json_line(&resp);
                    }
                    continue;
                }
                match http_post_mcp(cfg.port, &cfg.token, t.as_bytes()) {
                    Ok(res) => {
                        if res.status == 200 || res.status == 400 {
                            if !res.body.is_empty() {
                                if let Ok(v) = serde_json::from_slice::<Value>(&res.body) {
                                    emit_json_line(&v);
                                } else {
                                    let txt = String::from_utf8_lossy(&res.body).to_string();
                                    if let Some(resp) = bridge_error_response(&req, -32603, &format!("MCP 服务返回异常响应（{}）", txt.chars().take(200).collect::<String>())) {
                                        emit_json_line(&resp);
                                    }
                                }
                            }
                        } else if res.status == 401 {
                            if let Some(resp) = bridge_error_response(&req, -32001, "MCP Token 无效：请在云猫笔记设置中重置 Token 并更新客户端配置。") {
                                emit_json_line(&resp);
                            }
                        } else if res.status == 202 {
                            // notification accepted, no output
                        } else {
                            let txt = String::from_utf8_lossy(&res.body).chars().take(200).collect::<String>();
                            if let Some(resp) = bridge_error_response(&req, -32603, &format!("MCP 服务返回 HTTP {}：{}", res.status, txt)) {
                                emit_json_line(&resp);
                            }
                        }
                    }
                    Err(_) => {
                        if let Some(resp) = bridge_error_response(&req, -32000, "无法连接云猫笔记：请确认云猫笔记已启动，且设置 → 功能 → MCP 服务 已开启。") {
                            emit_json_line(&resp);
                        }
                    }
                }
            }
            Err(_) => break,
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("cloudcat-mcp-test-{}-{}", tag, std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn config_roundtrip_defaults_disabled_and_is_0600() {
        let dir = temp_dir("cfg");
        let c0 = load_config(&dir);
        assert!(!c0.enabled);
        assert!(!c0.allow_write);
        assert_eq!(c0.port, 37821);
        assert!(c0.token.is_empty());

        let mut c = c0.clone();
        c.enabled = true;
        c.allow_write = true;
        c.token = gen_token();
        c.port = 37888;
        assert!(c.token.len() >= 24);
        save_config(&dir, &c).unwrap();
        let c1 = load_config(&dir);
        assert!(c1.enabled && c1.allow_write);
        assert_eq!(c1.port, 37888);
        assert_eq!(c1.token, c.token);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(config_path(&dir)).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tool_definitions_cover_p0_contract() {
        let defs = tool_definitions();
        let names: Vec<String> = defs.iter().map(|t| t["name"].as_str().unwrap_or("").to_string()).collect();
        let expect = [
            "search_notes", "get_note", "create_note", "update_note", "update_note_meta",
            "list_contacts", "create_contact", "update_contact",
            "list_knowledge_bases", "list_folder_tree", "list_tags", "list_todos", "create_todo",
            "update_todo", "list_events", "create_event", "get_daily_brief", "get_weekly_brief",
        ];
        assert_eq!(names.len(), expect.len());
        for n in expect {
            assert!(names.iter().any(|x| x == n), "missing tool {n}");
        }
        for t in &defs {
            assert_eq!(t["inputSchema"]["type"], "object", "schema for {}", t["name"]);
            let n = t["name"].as_str().unwrap();
            let read_only = t["annotations"]["readOnlyHint"].as_bool().unwrap();
            assert_eq!(read_only, !is_write_tool(n), "readOnly annotation mismatch {n}");
            assert!(!t["description"].as_str().unwrap_or("").is_empty());
        }
    }

    #[test]
    fn http_post_bridge_sends_bearer_and_parses_response() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let req = read_request(&mut s).unwrap().unwrap();
            let head = format!("{} {} HTTP/1.1\r\n{}", req.method, req.path, req.headers.lines().skip(1).collect::<Vec<_>>().join("\r\n"));
            assert!(req.method == "POST" && req.path == "/mcp");
            assert!(head.contains("Authorization: Bearer secret-token"), "auth header missing: {head}");
            let body = "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"ok\":true}}";
            let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
            s.write_all(resp.as_bytes()).unwrap();
            let _ = s.flush();
        });
        let payload = br#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#;
        let res = http_post_mcp(port, "secret-token", payload).unwrap();
        assert_eq!(res.status, 200);
        let v: Value = serde_json::from_slice(&res.body).unwrap();
        assert_eq!(v["result"]["ok"], true);
        server.join().unwrap();
    }

    #[test]
    fn jsonrpc_protocol_initialize_list_notify_and_call() {
        let init = json!({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": { "protocolVersion": "2025-03-26", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } }
        });
        let resp = process_jsonrpc_with(&init, |_| Err((-32603, "should not call".into()))).unwrap();
        assert_eq!(resp["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(resp["result"]["serverInfo"]["name"], "cloudcat-notes");
        assert!(resp["result"]["capabilities"]["tools"].is_object());

        let init_default = json!({"jsonrpc":"2.0","id":2,"method":"initialize","params":{}});
        let resp2 = process_jsonrpc_with(&init_default, |_| Ok(json!({}))).unwrap();
        assert_eq!(resp2["result"]["protocolVersion"], "2025-06-18");

        let list = json!({"jsonrpc":"2.0","id":3,"method":"tools/list"});
        let resp3 = process_jsonrpc_with(&list, |_| Ok(json!({}))).unwrap();
        assert_eq!(resp3["result"]["tools"].as_array().unwrap().len(), 18);

        let note = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
        assert!(process_jsonrpc_with(&note, |_| Ok(json!({}))).is_none());

        let call = json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_tags","arguments":{}}});
        let resp4 = process_jsonrpc_with(&call, |p| {
            assert_eq!(p["name"], "list_tags");
            Ok(json!({"content":[{"type":"text","text":"{\"tags\":[]}"}],"isError":false}))
        }).unwrap();
        assert_eq!(resp4["id"], 4);
        assert_eq!(resp4["result"]["isError"], false);
        assert!(resp4["result"]["content"][0]["text"].as_str().unwrap().contains("tags"));

        let unknown = json!({"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"nope"}});
        let resp5 = process_jsonrpc_with(&unknown, |_| Err((-32602, "未知工具：nope".into()))).unwrap();
        assert_eq!(resp5["error"]["code"], -32602);

        let badmethod = json!({"jsonrpc":"2.0","id":6,"method":"whatever"});
        assert_eq!(process_jsonrpc_with(&badmethod, |_| Ok(json!({}))).unwrap()["error"]["code"], -32601);

        let ping = json!({"jsonrpc":"2.0","id":7,"method":"ping"});
        assert_eq!(process_jsonrpc_with(&ping, |_| Ok(json!({}))).unwrap()["result"], json!({}));
    }

    #[test]
    fn auth_and_path_helpers() {
        let req = HttpRequest {
            method: "POST".into(),
            path: "/mcp".into(),
            headers: "POST /mcp HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer abc123\r\n".into(),
            body: vec![],
        };
        assert!(check_auth(&req, "abc123"));
        assert!(!check_auth(&req, "wrong"));
        let mut req2 = req.clone();
        req2.headers = "POST /mcp HTTP/1.1\r\nHost: x\r\n".into();
        assert!(!check_auth(&req2, "abc123"));
    }
}
