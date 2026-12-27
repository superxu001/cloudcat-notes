//! 增量同步 v2：把桌面端状态拆成可独立比较的实体，并生成内容寻址清单。
//!
//! 设计要点：
//! - 本地 SQLite 仍是唯一数据库；这里只做只读快照和序列化。
//! - 实体键统一为 `<type>:<id>`；id 可以包含冒号（历史版本、需求、里程碑）。
//! - 哈希统一为 sha256(canonical_json(value))，Rust 与移动端 JS 使用同一套规范化 JSON。
//! - 笔记正文拆为 doc_content（去掉内联图片的骨架 HTML）与 doc_media（按顺序的图片 src 列表），
//!   这样手机选择「不同步图片」时仍能按正文骨架做三方合并，不会把图片差异误判成正文冲突。

use flate2::write::GzEncoder;
use flate2::Compression;
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::io::Write;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// 跨端同步的白名单设置；主题、快捷键、飞书密钥、本机路径等不进入同步。
pub const SHARED_SETTING_KEYS: &[&str] = &[
    "revKeep",
    "revInterval",
    "calendarOn",
    "scheduleBoard",
    "projectsOn",
    "quickNotesOn",
    "todoBoardOn",
    "mindnoteOn",
    "contactsOn",
    "boardOn",
    "pasteImageCompress",
    "pasteImageQuality",
    "pageWidth",
];

#[derive(Debug, Clone)]
pub struct Entity {
    pub key: String,
    pub etype: String,
    pub id: String,
    pub value: Value,
    pub hash: String,
}

#[derive(Debug, Default)]
pub struct Snapshot {
    pub entities: BTreeMap<String, Entity>,
    /// 原始笔记正文（可能还是 asset:// 本地地址）
    pub raw_html_by_doc: HashMap<String, String>,
    pub skeleton_by_doc: HashMap<String, String>,
    pub media_srcs_by_doc: HashMap<String, Vec<String>>,
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    let out = h.finalize();
    let mut s = String::with_capacity(out.len() * 2);
    for b in out.iter() {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

/// 与移动端一致的 JSON 规范化：对象键排序、无多余空格、整数不写成 1.0。
pub fn canonical_json(v: &Value) -> String {
    match v {
        Value::Null => "null".to_string(),
        Value::Bool(b) => {
            if *b { "true".to_string() } else { "false".to_string() }
        }
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(u) = n.as_u64() {
                u.to_string()
            } else if let Some(f) = n.as_f64() {
                if f.is_finite() && f.fract() == 0.0 && f.abs() < 9_007_199_254_740_991.0 {
                    format!("{}", f as i64)
                } else {
                    // 非整数统一保留 9 位小数并去尾零（与移动端 JS toFixed(9) 完全一致），
                    // 避免 Rust ryu 与 JS dtoa 对同一 f64 的最短表示出现末位差异导致哈希不一致。
                    let raw = format!("{:.9}", f);
                    let trimmed = raw.trim_end_matches('0').trim_end_matches('.');
                    if trimmed == "-0" || trimmed.is_empty() { "0".to_string() } else { trimmed.to_string() }
                }
            } else {
                n.to_string()
            }
        }
        Value::String(s) => serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()),
        Value::Array(arr) => {
            let mut out = String::from("[");
            for (i, item) in arr.iter().enumerate() {
                if i > 0 { out.push(','); }
                out.push_str(&canonical_json(item));
            }
            out.push(']');
            out
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = String::from("{");
            for (i, k) in keys.iter().enumerate() {
                if i > 0 { out.push(','); }
                out.push_str(&serde_json::to_string(*k).unwrap_or_else(|_| "\"\"".into()));
                out.push(':');
                out.push_str(&canonical_json(&map[*k]));
            }
            out.push('}');
            out
        }
    }
}

pub fn hash_value(v: &Value) -> String {
    sha256_hex(canonical_json(v).as_bytes())
}

pub fn entity_key(etype: &str, id: &str) -> String {
    format!("{etype}:{id}")
}

fn entity(etype: &str, id: &str, value: Value) -> Entity {
    let hash = hash_value(&value);
    Entity {
        key: entity_key(etype, id),
        etype: etype.to_string(),
        id: id.to_string(),
        value,
        hash,
    }
}

fn split_entity_key(key: &str) -> (String, String) {
    match key.split_once(':') {
        Some((t, id)) => (t.to_string(), id.to_string()),
        None => (key.to_string(), String::new()),
    }
}

fn push_item(entities: &mut BTreeMap<String, Entity>, etype: &str, id: String, value: &Value) {
    if id.is_empty() { return; }
    let e = entity(etype, &id, value.clone());
    entities.insert(e.key.clone(), e);
}

fn state_str<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(|x| x.as_str())
}

fn id_of(v: &Value, fallback: &str) -> String {
    match v.get("id") {
        Some(Value::String(s)) if !s.is_empty() => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => fallback.to_string(),
    }
}

/// 扫描 `<img ... src="...">` 的 src 属性值，保持出现顺序（不做 HTML 实体解码，与原串一致）。
pub fn extract_img_srcs(input: &str) -> Vec<String> {
    let lower = input.to_ascii_lowercase();
    let bytes = input.as_bytes();
    let mut out = Vec::new();
    let mut i = 0usize;
    while let Some(rel) = lower[i..].find("<img") {
        let start = i + rel;
        // 避免匹配 <image> 之类标签：后面必须是空白、'>' 或 '/'
        let after = start + 4;
        if after < bytes.len() {
            let c = bytes[after] as char;
            if !(c.is_whitespace() || c == '>' || c == '/') {
                i = after;
                continue;
            }
        }
        let tag_end = lower[start..].find('>').map(|p| start + p).unwrap_or(lower.len());
        let tag = &input[start..tag_end];
        if let Some(val) = find_attr_value(tag, "src") {
            out.push(val);
        }
        i = (tag_end + 1).min(lower.len());
        if tag_end >= lower.len() { break; }
    }
    out
}

fn find_attr_value(tag: &str, attr: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let bytes = tag.as_bytes();
    let lb = lower.as_bytes();
    let mut i = 0usize;
    while i + attr.len() <= lb.len() {
        if let Some(rel) = lower[i..].find(attr) {
            let pos = i + rel;
            let bc = if pos > 0 { lb[pos - 1] as char } else { ' ' };
            let before_ok = !(bc.is_ascii_alphanumeric() || bc == '-' || bc == '_' || bc == ':');
            let after = pos + attr.len();
            let after_ok = after < lb.len() && !(lb[after] as char).is_ascii_alphanumeric() && lb[after] as char != '-';
            if before_ok && after_ok {
                let mut j = after;
                while j < lb.len() && (lb[j] as char).is_whitespace() { j += 1; }
                if j < lb.len() && lb[j] == b'=' {
                    j += 1;
                    while j < lb.len() && (lb[j] as char).is_whitespace() { j += 1; }
                    if j < lb.len() {
                        let q = bytes[j] as char;
                        if q == '"' || q == '\'' {
                            let vstart = j + 1;
                            if let Some(end_rel) = tag[vstart..].find(q) {
                                return Some(tag[vstart..vstart + end_rel].to_string());
                            }
                            return Some(tag[vstart..].to_string());
                        } else {
                            let mut e = j;
                            while e < bytes.len() {
                                let c = bytes[e] as char;
                                if c.is_whitespace() || c == '>' || c == '/' { break; }
                                e += 1;
                            }
                            return Some(tag[j..e].to_string());
                        }
                    }
                }
            }
            i = after.max(pos + 1);
        } else {
            break;
        }
    }
    None
}

/// 只读取数据库，生成实体清单；不写入任何数据。
pub fn load_snapshot_from_conn(conn: &Connection) -> Result<Snapshot, String> {
    let state_json = crate::db::load_state(conn)?
        .ok_or_else(|| "数据库里还没有笔记数据，请先在电脑端保存一次".to_string())?;
    let state: Value = serde_json::from_str(&state_json)
        .map_err(|e| format!("电脑端数据格式异常：{e}"))?;
    if !state.get("docs").map(|v| v.is_array()).unwrap_or(false) {
        return Err("电脑端数据格式异常（缺少 docs）".into());
    }

    let mut doc_contents: HashMap<String, String> = HashMap::new();
    for (k, v) in crate::db::load_kv_prefix(conn, "doc:")? {
        if let Some(id) = k.strip_prefix("doc:") {
            doc_contents.insert(id.to_string(), v);
        }
    }

    let mut revisions: Vec<Value> = Vec::new();
    for (k, v) in crate::db::load_kv_prefix(conn, "rev:")? {
        if !k.starts_with("rev:") { continue; }
        if let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&v) {
            revisions.extend(arr.into_iter());
        }
    }
    // 兼容旧数据：revisions 若只在 state 里且库里没有 rev: 键
    if revisions.is_empty() {
        if let Some(arr) = state.get("revisions").and_then(|v| v.as_array()) {
            revisions.extend(arr.iter().cloned());
        }
    }

    Ok(build_snapshot_from_state(&state, &doc_contents, &revisions))
}

pub fn load_snapshot(db_path: &Path) -> Result<Snapshot, String> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(db_path, flags)
        .map_err(|e| format!("读取电脑端数据库失败：{e}"))?;
    let _ = conn.busy_timeout(Duration::from_secs(6));
    let _ = conn.execute_batch("BEGIN");
    let snapshot = load_snapshot_from_conn(&conn);
    let _ = conn.execute_batch("COMMIT");
    snapshot
}

pub fn build_snapshot_from_state(
    state: &Value,
    doc_contents: &HashMap<String, String>,
    revisions: &[Value],
) -> Snapshot {
    let mut snap = Snapshot::default();

    // 1. 笔记：meta / 正文骨架 / 图片源列表
    if let Some(docs) = state.get("docs").and_then(|v| v.as_array()) {
        for d in docs {
            let id = id_of(d, "");
            if id.is_empty() { continue; }
            let mut meta = d.clone();
            if let Some(obj) = meta.as_object_mut() {
                obj.remove("content");
            }
            push_item(&mut snap.entities, "doc_meta", id.clone(), &meta);

            let raw = doc_contents.get(&id).cloned().or_else(|| {
                d.get("content").and_then(|v| v.as_str()).map(|s| s.to_string())
            }).unwrap_or_default();
            let skeleton = crate::sync_server::strip_img_html(&raw);
            let srcs = extract_img_srcs(&raw);
            let content_entity = entity("doc_content", &id, Value::String(skeleton.clone()));
            snap.entities.insert(content_entity.key.clone(), content_entity);
            let media_array = Value::Array(srcs.iter().map(|s| Value::String(s.clone())).collect());
            let media_entity = entity("doc_media", &id, media_array);
            snap.entities.insert(media_entity.key.clone(), media_entity);
            snap.raw_html_by_doc.insert(id.clone(), raw);
            snap.skeleton_by_doc.insert(id.clone(), skeleton);
            snap.media_srcs_by_doc.insert(id.clone(), srcs);
        }
    }

    // 2. 历史版本
    for r in revisions {
        let doc_id = state_str(r, "docId").unwrap_or("");
        if doc_id.is_empty() { continue; }
        let rid = match r.get("id") {
            Some(Value::String(s)) if !s.is_empty() => s.clone(),
            Some(Value::Number(n)) => n.to_string(),
            _ => format!("ts{}", r.get("ts").and_then(|v| v.as_i64()).unwrap_or(0)),
        };
        let id = format!("{}:{}", doc_id, rid);
        push_item(&mut snap.entities, "doc_rev", id, r);
    }

    // 3. 目录 / 日程 / 小记
    if let Some(arr) = state.get("folders").and_then(|v| v.as_array()) {
        for (i, item) in arr.iter().enumerate() {
            let id = id_of(item, &format!("idx{}", i));
            push_item(&mut snap.entities, "folder", id, item);
        }
    }
    if let Some(arr) = state.get("events").and_then(|v| v.as_array()) {
        for (i, item) in arr.iter().enumerate() {
            let id = id_of(item, &format!("idx{}", i));
            push_item(&mut snap.entities, "event", id, item);
        }
    }
    if let Some(arr) = state.pointer("/memoData/memos").and_then(|v| v.as_array()) {
        for (i, item) in arr.iter().enumerate() {
            let id = id_of(item, &format!("idx{}", i));
            push_item(&mut snap.entities, "memo", id, item);
        }
    }

    // 4. 待办
    if let Some(todo) = state.get("todoData") {
        let collections = [
            ("workspaces", "todo_ws"),
            ("stages", "todo_stage"),
            ("lists", "todo_list"),
            ("tasks", "todo_task"),
        ];
        for (field, etype) in collections {
            if let Some(arr) = todo.get(field).and_then(|v| v.as_array()) {
                for (i, item) in arr.iter().enumerate() {
                    let id = id_of(item, &format!("idx{}", i));
                    push_item(&mut snap.entities, etype, id, item);
                }
            }
        }
    }

    // 5. 项目：项目元信息 / 需求 / 里程碑拆分
    if let Some(projects) = state.pointer("/projectsData/projects").and_then(|v| v.as_array()) {
        for p in projects {
            let pid = id_of(p, "");
            if pid.is_empty() { continue; }
            let mut meta = p.clone();
            let reqs = p.get("requirements").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let mss = p.get("milestones").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            if let Some(obj) = meta.as_object_mut() {
                obj.remove("requirements");
                obj.remove("milestones");
            }
            push_item(&mut snap.entities, "project_meta", pid.clone(), &meta);
            for (i, req) in reqs.iter().enumerate() {
                let rid = id_of(req, &format!("idx{}", i));
                push_item(&mut snap.entities, "requirement", format!("{}:{}", pid, rid), req);
            }
            for (i, ms) in mss.iter().enumerate() {
                let mid = id_of(ms, &format!("idx{}", i));
                push_item(&mut snap.entities, "milestone", format!("{}:{}", pid, mid), ms);
            }
        }
    }

    // 6. 联系人：people 数组 + peopleInfo 对象合并为 contact:<name>
    {
        let mut names: Vec<String> = Vec::new();
        let mut seen: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
        if let Some(arr) = state.get("people").and_then(|v| v.as_array()) {
            for n in arr {
                if let Some(s) = n.as_str() {
                    if !s.is_empty() && seen.insert(s.to_string()) {
                        names.push(s.to_string());
                    }
                }
            }
        }
        if let Some(info) = state.get("peopleInfo").and_then(|v| v.as_object()) {
            for k in info.keys() {
                if seen.insert(k.clone()) {
                    names.push(k.clone());
                }
            }
        }
        for name in names {
            let info = state.pointer("/peopleInfo").and_then(|v| v.get(&name)).cloned();
            let val = json!({"name": name, "info": info});
            push_item(&mut snap.entities, "contact", name, &val);
        }
    }

    // 7. 白名单设置
    if let Some(settings) = state.get("settings").and_then(|v| v.as_object()) {
        for key in SHARED_SETTING_KEYS {
            if let Some(val) = settings.get(*key) {
                push_item(&mut snap.entities, "setting", (*key).to_string(), val);
            }
        }
    }

    snap
}

fn resolve_full_html_cached(raw: &str, data_dir: &Path, cache: &mut HashMap<String, String>) -> String {
    if raw.contains("asset://localhost/") {
        crate::sync_server::inline_assets(raw, data_dir, cache)
    } else {
        raw.to_string()
    }
}

/// 压缩 JSON 字节（OSS 对象统一以 gzip 形式存储，避免依赖 OSS 透明压缩）
pub fn gzip_json(v: &Value) -> Result<Vec<u8>, String> {
    let body = serde_json::to_vec(v).map_err(|e| e.to_string())?;
    let mut enc = GzEncoder::new(Vec::new(), Compression::new(5));
    enc.write_all(&body).map_err(|e| e.to_string())?;
    enc.finish().map_err(|e| e.to_string())
}

pub fn media_object_key(doc_id: &str, media_hash: &str) -> String {
    // 只保留 docId 的安全字符
    let safe: String = doc_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect();
    format!("media/{}/{}.json.gz", safe, media_hash)
}

fn batch_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    format!("{:x}{:x}", nanos, std::process::id())
}

/// 局域网 v2 增量计划。
///
/// bootstrap=true 时按 `local` 清单补齐差异（不给删除）；否则按 `base` 基线算变更与删除。
/// 图片是否包含在 doc_content/doc_media 的 HTML 里由 `images` 决定；images=false 时不返回 doc_media 变更。
pub fn build_lan_plan(
    db_path: &Path,
    data_dir: &Path,
    base: &BTreeMap<String, String>,
    local: Option<&BTreeMap<String, String>>,
    bootstrap: bool,
    images: bool,
) -> Result<Value, String> {
    let snap = load_snapshot(db_path)?;
    let empty = BTreeMap::new();
    let compare = if bootstrap {
        local.unwrap_or(&empty)
    } else {
        base
    };

    let mut manifest: BTreeMap<String, String> = BTreeMap::new();
    for (k, e) in &snap.entities {
        manifest.insert(k.clone(), e.hash.clone());
    }

    let mut changed_keys: Vec<&String> = Vec::new();
    for (k, e) in &snap.entities {
        if compare.get(k).map(|h| h.as_str()) != Some(e.hash.as_str()) {
            changed_keys.push(k);
        }
    }

    let mut deleted: Vec<Value> = Vec::new();
    if !bootstrap {
        for k in base.keys() {
            if !snap.entities.contains_key(k) {
                let (etype, id) = split_entity_key(k);
                deleted.push(json!({"type": etype, "id": id}));
            }
        }
    }

    let mut cache: HashMap<String, String> = HashMap::new();
    let mut changes: Vec<Value> = Vec::new();
    let mut content_sent: std::collections::HashSet<String> = std::collections::HashSet::new();

    // 先处理 doc_content，便于 doc_media 判断是否需要重复携带完整 HTML
    for k in changed_keys.iter().copied() {
        let e = &snap.entities[k];
        if e.etype != "doc_content" { continue; }
        let doc_id = &e.id;
        let skeleton = e.value.as_str().unwrap_or("");
        let html = if images {
            let raw = snap.raw_html_by_doc.get(doc_id).map(|s| s.as_str()).unwrap_or("");
            resolve_full_html_cached(raw, data_dir, &mut cache)
        } else {
            skeleton.to_string()
        };
        changes.push(json!({
            "type": "doc_content",
            "id": doc_id,
            "data": {
                "html": html,
                "skeletonHtml": skeleton,
                "hash": e.hash,
                "contentHash": e.hash,
                "full": images
            }
        }));
        content_sent.insert(doc_id.clone());
    }

    for k in changed_keys.iter().copied() {
        let e = &snap.entities[k];
        match e.etype.as_str() {
            "doc_content" => {}
            "doc_media" => {
                let doc_id = &e.id;
                let srcs = snap.media_srcs_by_doc.get(doc_id).cloned().unwrap_or_default();
                if !images {
                    // 未勾选图片时不下发完整 HTML，只告知“有/无图片”与跳过状态，便于手机端统计和稍后补齐
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "skipped": true, "empty": srcs.is_empty()}
                    }));
                    continue;
                }
                if content_sent.contains(doc_id) {
                    // 完整 HTML 已随 doc_content 发过，这里只告知 mediaHash（在 manifest 里）
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "inline": true}
                    }));
                } else if srcs.is_empty() {
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "empty": true}
                    }));
                } else {
                    let raw = snap.raw_html_by_doc.get(doc_id).map(|s| s.as_str()).unwrap_or("");
                    let full = resolve_full_html_cached(raw, data_dir, &mut cache);
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "html": full}
                    }));
                }
            }
            _ => {
                changes.push(json!({
                    "type": e.etype,
                    "id": e.id,
                    "data": e.value,
                    "hash": e.hash
                }));
            }
        }
    }

    let stats = json!({
        "entities": snap.entities.len(),
        "changed": changes.len(),
        "deleted": deleted.len()
    });

    Ok(json!({
        "ok": true,
        "protocol": 2,
        "batchId": batch_id(),
        "serverTime": chrono::Utc::now().timestamp_millis(),
        "manifest": manifest,
        "changes": changes,
        "deleted": deleted,
        "stats": stats
    }))
}

/// 供 OSS 上传使用：给定上次已上传的 manifest，生成新增量包的内容（尚不含 seq/epoch）与媒体对象。
pub struct PackBuild {
    pub new_manifest: BTreeMap<String, String>,
    pub changes: Vec<Value>,
    pub deleted: Vec<Value>,
    pub media_objects: Vec<(String, Vec<u8>)>, // (objectKey, gzip JSON bytes)
    pub media_keys: Vec<String>,
}

pub fn build_pack_against_manifest(
    snap: &Snapshot,
    data_dir: &Path,
    prev_manifest: &BTreeMap<String, String>,
) -> PackBuild {
    build_pack_against_manifest_opts(snap, data_dir, prev_manifest, false)
}

/// refresh_all_media=true 时强制重建所有含图片笔记的媒体对象并下发 doc_media 刷新通知，
/// 用于升级后一次性修复历史媒体对象中的坏路径/旧正文。
pub fn build_pack_against_manifest_opts(
    snap: &Snapshot,
    data_dir: &Path,
    prev_manifest: &BTreeMap<String, String>,
    refresh_all_media: bool,
) -> PackBuild {
    let mut new_manifest: BTreeMap<String, String> = BTreeMap::new();
    for (k, e) in &snap.entities {
        new_manifest.insert(k.clone(), e.hash.clone());
    }

    // 正文发生变化的笔记：即使图片 src 列表没变，也必须刷新媒体对象（完整 HTML 需要跟随正文更新）
    let mut content_changed: std::collections::HashSet<String> = std::collections::HashSet::new();
    for (k, e) in &snap.entities {
        if e.etype == "doc_content"
            && prev_manifest.get(k).map(|h| h.as_str()) != Some(e.hash.as_str())
        {
            content_changed.insert(e.id.clone());
        }
    }

    let mut changes: Vec<Value> = Vec::new();
    let mut deleted: Vec<Value> = Vec::new();
    let mut media_objects: Vec<(String, Vec<u8>)> = Vec::new();
    let mut media_keys: Vec<String> = Vec::new();
    let mut seen_media: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut cache: HashMap<String, String> = HashMap::new();

    for (k, e) in &snap.entities {
        let unchanged = prev_manifest.get(k).map(|h| h.as_str()) == Some(e.hash.as_str());
        if unchanged {
            if e.etype == "doc_media" && (refresh_all_media || content_changed.contains(&e.id)) {
                let doc_id = &e.id;
                let srcs = snap.media_srcs_by_doc.get(doc_id).cloned().unwrap_or_default();
                if !srcs.is_empty() {
                    let media_key = media_object_key(doc_id, &e.hash);
                    if seen_media.insert(media_key.clone()) {
                        let raw = snap.raw_html_by_doc.get(doc_id).map(|s| s.as_str()).unwrap_or("");
                        let full = resolve_full_html_cached(raw, data_dir, &mut cache);
                        if let Ok(gz) = gzip_json(&json!({"html": full})) {
                            media_objects.push((media_key.clone(), gz));
                            media_keys.push(media_key.clone());
                        }
                    }
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "mediaKey": media_key, "refreshed": true}
                    }));
                }
            }
            continue;
        }
        match e.etype.as_str() {
            "doc_content" => {
                let skeleton = e.value.as_str().unwrap_or("");
                changes.push(json!({
                    "type": "doc_content",
                    "id": e.id,
                    "data": {
                        "html": skeleton,
                        "skeletonHtml": skeleton,
                        "hash": e.hash,
                        "full": false
                    }
                }));
            }
            "doc_media" => {
                let doc_id = &e.id;
                let srcs = snap.media_srcs_by_doc.get(doc_id).cloned().unwrap_or_default();
                let media_key = media_object_key(doc_id, &e.hash);
                if !srcs.is_empty() {
                    if seen_media.insert(media_key.clone()) {
                        let raw = snap.raw_html_by_doc.get(doc_id).map(|s| s.as_str()).unwrap_or("");
                        let full = resolve_full_html_cached(raw, data_dir, &mut cache);
                        if let Ok(gz) = gzip_json(&json!({"html": full})) {
                            media_objects.push((media_key.clone(), gz));
                            media_keys.push(media_key.clone());
                        }
                    }
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "mediaKey": media_key}
                    }));
                } else {
                    changes.push(json!({
                        "type": "doc_media",
                        "id": doc_id,
                        "data": {"hash": e.hash, "mediaHash": e.hash, "empty": true}
                    }));
                }
            }
            _ => {
                changes.push(json!({
                    "type": e.etype,
                    "id": e.id,
                    "data": e.value,
                    "hash": e.hash
                }));
            }
        }
    }

    for k in prev_manifest.keys() {
        if !snap.entities.contains_key(k) {
            let (etype, id) = split_entity_key(k);
            deleted.push(json!({"type": etype, "id": id}));
        }
    }

    PackBuild {
        new_manifest,
        changes,
        deleted,
        media_objects,
        media_keys,
    }
}

/// 生成完整快照变更列表（给 OSS 首次/兜底使用）
pub fn build_full_snapshot_changes(
    snap: &Snapshot,
    data_dir: &Path,
) -> (Vec<Value>, Vec<(String, Vec<u8>)>, Vec<String>) {
    let empty = BTreeMap::new();
    let pack = build_pack_against_manifest(snap, data_dir, &empty);
    (pack.changes, pack.media_objects, pack.media_keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_json_matches_expected_order_and_numbers() {
        let v = json!({"b": 1, "a": [true, null, "中文", 2.5], "c": {"z": 0, "y": "x"}});
        assert_eq!(canonical_json(&v), r#"{"a":[true,null,"中文",2.5],"b":1,"c":{"y":"x","z":0}}"#);
    }

    #[test]
    fn extract_img_srcs_handles_quotes_and_case() {
        let html = r#"<p>hi</p><figure class="img-blk"><img alt="x" src="data:image/png;base64,AAA"></figure><IMG SRC='asset://localhost/a.png'><img data-src="no" src=foo.jpg>"#;
        assert_eq!(extract_img_srcs(html), vec![
            "data:image/png;base64,AAA".to_string(),
            "asset://localhost/a.png".to_string(),
            "foo.jpg".to_string()
        ]);
    }

    /// 在真实数据库只读副本上打印 manifest，供 Node 侧做跨语言哈希对账（默认忽略）。
    /// 用法：SYNC_V2_DB=/path/copy.db SYNC_V2_OUT=/tmp/rust_manifest.json cargo test --lib sync_v2::tests::dump_manifest_for_real_db -- --ignored --nocapture
    #[test]
    #[ignore]
    fn dump_manifest_for_real_db() {
        let db = std::env::var("SYNC_V2_DB").expect("SYNC_V2_DB");
        let out = std::env::var("SYNC_V2_OUT").expect("SYNC_V2_OUT");
        let snap = load_snapshot(Path::new(&db)).expect("load snapshot");
        let manifest: BTreeMap<String, String> = snap.entities.iter()
            .map(|(k, e)| (k.clone(), e.hash.clone()))
            .collect();
        std::fs::write(&out, serde_json::to_string_pretty(&manifest).unwrap()).unwrap();
        if let Ok(key) = std::env::var("SYNC_V2_DUMP_KEY") {
            if let Some(e) = snap.entities.get(&key) {
                let c = canonical_json(&e.value);
                std::fs::write(format!("{}.canon.txt", out), &c).unwrap();
                eprintln!("dumped canonical {} bytes for {}", c.len(), key);
            }
        }
        eprintln!("wrote {} entities to {}", manifest.len(), out);
    }

    #[test]
    fn pack_refreshes_media_when_doc_content_changes() {
        let dir = std::env::temp_dir().join(format!("cloudcat media refresh {}", std::process::id()));
        let assets = dir.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        let img = assets.join("pic.png");
        std::fs::write(&img, [137u8, 80, 78, 71, 13, 10, 26, 10]).unwrap();
        let url = format!("asset://localhost/{}", img.to_string_lossy());
        let html1 = format!("<p>第一版</p><figure class=\"img-blk\"><img src=\"{url}\"></figure>");
        let html2 = format!("<p>第二版增加一行</p><figure class=\"img-blk\"><img src=\"{url}\"></figure>");
        let state = serde_json::json!({
            "docs": [{"id": "d1", "title": "图文", "updated": 1000}],
            "folders": [], "events": [], "memoData": {"memos": []}, "settings": {}
        });
        let mut c1 = HashMap::new();
        c1.insert("d1".to_string(), html1);
        let snap1 = build_snapshot_from_state(&state, &c1, &[]);
        let prev: BTreeMap<String, String> = snap1.entities.iter().map(|(k, e)| (k.clone(), e.hash.clone())).collect();
        let mut c2 = HashMap::new();
        c2.insert("d1".to_string(), html2);
        let snap2 = build_snapshot_from_state(&state, &c2, &[]);
        let pack = build_pack_against_manifest(&snap2, &dir, &prev);
        let media_change = pack.changes.iter().find(|c| c["type"] == "doc_media" && c["id"] == "d1").expect("正文变化时应下发 doc_media 刷新");
        assert_eq!(media_change["data"]["refreshed"], Value::Bool(true));
        assert!(!pack.media_objects.is_empty(), "应重新生成媒体对象");
        assert_eq!(pack.media_keys.len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// 真实库只读验证：修复后的 inline_assets 与媒体刷新是否覆盖历史坏路径（默认忽略）
    /// 用法：SYNC_V2_DB=/tmp/pc.db SYNC_V2_MANIFEST=/tmp/current.json SYNC_V2_DATA_DIR=/path cargo test --lib verify_media_refresh_real_db -- --ignored --nocapture
    #[test]
    #[ignore]
    fn verify_media_refresh_real_db() {
        use std::io::Read;
        let db = std::env::var("SYNC_V2_DB").expect("SYNC_V2_DB");
        let manifest_path = std::env::var("SYNC_V2_MANIFEST").expect("SYNC_V2_MANIFEST");
        let data_dir = std::path::PathBuf::from(std::env::var("SYNC_V2_DATA_DIR").expect("SYNC_V2_DATA_DIR"));
        let snap = load_snapshot(Path::new(&db)).expect("load snapshot");
        let cur: Value = serde_json::from_str(&std::fs::read_to_string(&manifest_path).unwrap()).unwrap();
        let manifest: BTreeMap<String, String> = cur["manifest"].as_object().unwrap().iter()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_string())).collect();
        let pack = build_pack_against_manifest_opts(&snap, &data_dir, &manifest, true);
        let refreshed = pack.changes.iter().filter(|c| c["type"] == "doc_media" && c["data"]["refreshed"] == Value::Bool(true)).count();
        let mut bad = 0usize;
        for (key, bytes) in &pack.media_objects {
            let mut json = String::new();
            flate2::read::GzDecoder::new(&bytes[..]).read_to_string(&mut json).expect("gunzip media");
            if json.contains("asset://localhost/") || json.contains(" Support/") { bad += 1; eprintln!("bad media {}", key); }
            if key.contains("dyjar9go0ia") { let w4_data = json.matches("data:image/").count(); eprintln!("w4 media {} bytes, data images {}", json.len(), w4_data); }
        }
        eprintln!("refreshed doc_media changes {}, media objects {}, bad {}", refreshed, pack.media_objects.len(), bad);
        assert_eq!(bad, 0, "媒体对象不应残留坏路径或未内联的 asset 地址");
        assert!(refreshed > 0 && !pack.media_objects.is_empty());
    }
}