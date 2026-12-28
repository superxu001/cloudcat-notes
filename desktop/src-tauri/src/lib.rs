mod db;
mod hotkey;
mod notify;
mod oss;
mod sync_server;
mod sync_v2;
mod update;

/// 端到端自测脚本，编译期嵌入，方便随时在打包后的应用里复跑
const E2E_SCRIPT: &str = include_str!("../../tests/e2e.js");

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, State, WindowEvent};

pub struct AppState {
    pub conn: Mutex<rusqlite::Connection>,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub config_path: PathBuf,
    pub last_backup: Mutex<Option<i64>>,
    pub sync_server: Mutex<Option<sync_server::SyncHandle>>,
    /// 前端一次保存（多条 put_state/put_doc_content）期间为 true，同步服务/上传会短暂等待
    pub saving: Arc<AtomicBool>,
    /// OSS 上传串行锁：自动上传与手动上传不能并发写同一个 seq/指针
    pub oss_upload_lock: tokio::sync::Mutex<()>,
}

/* ---------------- 配置读写 ---------------- */

fn load_config(path: &PathBuf) -> oss::OssConfig {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<oss::OssConfig>(&s).ok())
        .unwrap_or_default()
}

fn save_config_to(path: &PathBuf, cfg: &oss::OssConfig) -> Result<(), String> {
    let s = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    std::fs::write(path, s).map_err(|e| format!("写入配置失败: {e}"))
}

/* ---------------- 备份核心 ---------------- */

/// 生成快照并上传。DB 操作在同步块内完成，避免跨 await 持有锁。
async fn run_backup(state: &AppState) -> Result<String, String> {
    let cfg = load_config(&state.config_path);
    if !cfg.is_ready() {
        return Err("尚未配置 OSS（endpoint / bucket / AccessKey）".into());
    }
    let tmp = state.data_dir.join("backup-snapshot.db");
    let bytes = {
        let conn = state.conn.lock().map_err(|e| e.to_string())?;
        db::snapshot(&conn, &tmp)?;
        std::fs::read(&tmp).map_err(|e| format!("读取快照失败: {e}"))?
    };
    let key = oss::backup_key(&cfg);
    oss::put_object(&cfg, &key, bytes).await?;
    let _ = std::fs::remove_file(&tmp);
    if let Ok(mut lb) = state.last_backup.lock() {
        *lb = Some(chrono::Utc::now().timestamp_millis());
    }
    Ok(key)
}

/* ---------------- 命令 ---------------- */

#[tauri::command]
fn get_state(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::load_state(&conn)
}

#[tauri::command]
fn put_state(state: State<'_, AppState>, json: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::save_state(&conn, &json)
}

/* ---------------- 拆分存储（P1）：正文 doc:<id> / 历史版本 rev:<docId> 独立于 state ---------------- */

#[tauri::command]
fn put_doc_content(state: State<'_, AppState>, id: String, html: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::save_kv(&conn, &format!("doc:{id}"), &html)
}

#[tauri::command]
fn del_doc_content(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::delete_kv(&conn, &format!("doc:{id}"))
}

#[tauri::command]
fn get_doc_contents(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let rows = db::load_kv_prefix(&conn, "doc:")?;
    let mut map = std::collections::HashMap::with_capacity(rows.len());
    for (k, v) in rows {
        if let Some(id) = k.strip_prefix("doc:") {
            map.insert(id.to_string(), v);
        }
    }
    Ok(map)
}

#[tauri::command]
fn put_doc_revisions(state: State<'_, AppState>, id: String, json: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::save_kv(&conn, &format!("rev:{id}"), &json)
}

#[tauri::command]
fn del_doc_revisions(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::delete_kv(&conn, &format!("rev:{id}"))
}

#[tauri::command]
fn get_doc_revisions(
    state: State<'_, AppState>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let rows = db::load_kv_prefix(&conn, "rev:")?;
    let mut map = std::collections::HashMap::with_capacity(rows.len());
    for (k, v) in rows {
        if let Some(id) = k.strip_prefix("rev:") {
            map.insert(id.to_string(), v);
        }
    }
    Ok(map)
}

/// 迁移/大量瘦身后压缩数据库文件（回收已删除大 state 占用的空闲页）
#[tauri::command]
fn compact_db(state: State<'_, AppState>) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let _ = conn.pragma_update(None, "wal_checkpoint", "TRUNCATE");
    conn.execute_batch("VACUUM").map_err(|e| format!("压缩数据库失败: {e}"))
}

/// 把附件/图片字节流写到应用数据目录下的 assets/，数据库里只存返回的 asset:// 地址。
#[tauri::command]
fn save_asset(state: State<AppState>, name: String, data: Vec<u8>) -> Result<String, String> {
    let dir = state.data_dir.join("assets");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let file = dir.join(if safe.is_empty() { "asset.bin".to_string() } else { safe });
    std::fs::write(&file, data).map_err(|e| e.to_string())?;
    Ok(format!("asset://localhost/{}", file.to_string_lossy()))
}

#[tauri::command]
async fn fetch_image(state: State<'_, AppState>, url: String, as_data: Option<bool>) -> Result<String, String> {
    let u = url.trim();
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Err("仅支持 http/https 图片".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let resp = client
        .get(u)
        .header("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CloudCat/1.0")
        .send()
        .await
        .map_err(|e| format!("下载图片失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("图片下载失败: HTTP {}", resp.status().as_u16()));
    }
    let ctype = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if !ctype.is_empty() && !ctype.starts_with("image/") && !ctype.contains("octet-stream") {
        return Err(format!("不是图片: {ctype}"));
    }
    if let Some(len) = resp.content_length() {
        if len > 20 * 1024 * 1024 {
            return Err("图片超过 20MB".into());
        }
    }
    let bytes = resp.bytes().await.map_err(|e| format!("读取图片失败: {e}"))?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("图片超过 20MB".into());
    }
    let mime = if ctype.starts_with("image/") {
        ctype.clone()
    } else if ctype.contains("png") {
        "image/png".to_string()
    } else if ctype.contains("gif") {
        "image/gif".to_string()
    } else if ctype.contains("webp") {
        "image/webp".to_string()
    } else if ctype.contains("svg") {
        "image/svg+xml".to_string()
    } else {
        "image/jpeg".to_string()
    };
    if as_data.unwrap_or(false) {
        use base64::Engine;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes.as_ref());
        return Ok(format!("data:{};base64,{}", mime, b64));
    }
    let ext = if ctype.contains("png") {
        "png"
    } else if ctype.contains("gif") {
        "gif"
    } else if ctype.contains("webp") {
        "webp"
    } else if ctype.contains("svg") {
        "svg"
    } else {
        "jpg"
    };
    let dir = state.data_dir.join("assets");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file = dir.join(format!("img_{}_{}.{}", nanos, std::process::id(), ext));
    std::fs::write(&file, &bytes).map_err(|e| e.to_string())?;
    Ok(format!("asset://localhost/{}", file.to_string_lossy()))
}

/// CalDAV / ICS 订阅请求：由 Rust 侧发 HTTP，绕开 WebView 的 CORS 限制。
/// 支持 GET / PROPFIND / REPORT / OPTIONS / HEAD，Basic 认证，手动跟随重定向（保留方法）。
/// 返回 JSON 字符串 `{ status, body, url }`，非 2xx 也返回给前端按业务处理（如 401 提示认证失败）。
#[tauri::command]
async fn caldav_request(
    method: String,
    url: String,
    username: Option<String>,
    password: Option<String>,
    body: Option<String>,
    depth: Option<String>,
) -> Result<String, String> {
    let m = method.trim().to_uppercase();
    if !["GET", "PROPFIND", "REPORT", "OPTIONS", "HEAD"].contains(&m.as_str()) {
        return Err(format!("不支持的请求方法: {m}"));
    }
    let mut cur = url.trim().to_string();
    if cur.starts_with("webcal://") {
        cur = cur.replacen("webcal://", "https://", 1);
    }
    if !(cur.starts_with("http://") || cur.starts_with("https://")) {
        return Err("仅支持 http/https 日历地址".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let req_method = reqwest::Method::from_bytes(m.as_bytes()).map_err(|e| e.to_string())?;
    let mut hops = 0u8;
    loop {
        let mut req = client
            .request(req_method.clone(), &cur)
            .header("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CloudCat/1.0 CalDAV")
            .header("Accept", "text/calendar, application/xml, text/xml, */*");
        if m == "PROPFIND" || m == "REPORT" {
            req = req.header("Content-Type", "application/xml; charset=utf-8");
        }
        if let Some(d) = depth.as_deref().filter(|s| !s.is_empty()) {
            req = req.header("Depth", d);
        }
        if let Some(u) = username.as_deref().filter(|s| !s.is_empty()) {
            req = req.basic_auth(u, Some(password.clone().unwrap_or_default()));
        }
        if let Some(b) = body.as_deref().filter(|s| !s.is_empty()) {
            req = req.body(b.to_string());
        }
        let resp = req.send().await.map_err(|e| format!("网络请求失败: {e}"))?;
        let status = resp.status();
        if status.is_redirection() {
            if let Some(loc) = resp.headers().get("location").and_then(|v| v.to_str().ok()) {
                hops += 1;
                if hops > 6 {
                    return Err("重定向次数过多".into());
                }
                let loc = loc.trim();
                cur = if loc.starts_with("http://") || loc.starts_with("https://") {
                    loc.to_string()
                } else if loc.starts_with("//") {
                    let scheme = cur.split("://").next().unwrap_or("https");
                    format!("{scheme}:{loc}")
                } else if loc.starts_with('/') {
                    let scheme_end = cur.find("://").map(|i| i + 3).unwrap_or(0);
                    let host_end = cur[scheme_end..]
                        .find('/')
                        .map(|i| scheme_end + i)
                        .unwrap_or(cur.len());
                    format!("{}{}", &cur[..host_end], loc)
                } else {
                    let base_end = cur.rfind('/').map(|i| i + 1).unwrap_or(cur.len());
                    format!("{}{}", &cur[..base_end], loc)
                };
                continue;
            }
        }
        if let Some(len) = resp.content_length() {
            if len > 30 * 1024 * 1024 {
                return Err("日历响应超过 30MB".into());
            }
        }
        let text = resp.text().await.map_err(|e| format!("读取响应失败: {e}"))?;
        if text.len() > 30 * 1024 * 1024 {
            return Err("日历响应超过 30MB".into());
        }
        return Ok(serde_json::json!({
            "status": status.as_u16(),
            "body": text,
            "url": cur,
        })
        .to_string());
    }
}

/* ---------------- 飞书开放平台：画板导出为图片 ---------------- */

fn feishu_http_err(status: reqwest::StatusCode, text: &str) -> String {
    let v: serde_json::Value = serde_json::from_str(text).unwrap_or(serde_json::Value::Null);
    let raw = text.chars().take(240).collect::<String>();
    let msg = v
        .get("msg")
        .or_else(|| v.get("message"))
        .or_else(|| v.get("error_description"))
        .or_else(|| v.get("error"))
        .and_then(|x| x.as_str())
        .map(|x| x.to_string())
        .unwrap_or(raw);
    let code = v.get("code").and_then(|x| x.as_i64()).unwrap_or(0);
    if code != 0 {
        format!("飞书接口错误 code={}：{}", code, msg)
    } else {
        format!("飞书接口错误（HTTP {}）：{}", status.as_u16(), msg)
    }
}

async fn feishu_post_json(url: &str, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let resp = client
        .post(url)
        .header("Content-Type", "application/json; charset=utf-8")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| format!("飞书接口网络请求失败: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| format!("读取飞书响应失败: {e}"))?;
    if !status.is_success() {
        return Err(feishu_http_err(status, &text));
    }
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|_| {
        format!("飞书响应格式异常（HTTP {}）：{}", status.as_u16(), text.chars().take(200).collect::<String>())
    })?;
    if let Some(code) = v.get("code").and_then(|x| x.as_i64()) {
        if code != 0 {
            return Err(feishu_http_err(status, &text));
        }
    }
    if v.get("error").is_some() && v.get("access_token").is_none() {
        return Err(feishu_http_err(status, &text));
    }
    Ok(v)
}

/// 用授权码换取 user_access_token（OAuth v2）
#[tauri::command]
async fn feishu_oauth_exchange(
    app_id: String,
    app_secret: String,
    code: String,
    redirect_uri: String,
) -> Result<serde_json::Value, String> {
    if app_id.trim().is_empty() || app_secret.trim().is_empty() {
        return Err("请先填写飞书应用的 App ID 和 App Secret".into());
    }
    let body = serde_json::json!({
        "grant_type": "authorization_code",
        "client_id": app_id.trim(),
        "client_secret": app_secret.trim(),
        "code": code.trim(),
        "redirect_uri": redirect_uri,
    });
    feishu_post_json("https://open.feishu.cn/open-apis/authen/v2/oauth/token", body).await
}

/// 刷新 user_access_token
#[tauri::command]
async fn feishu_oauth_refresh(
    app_id: String,
    app_secret: String,
    refresh_token: String,
) -> Result<serde_json::Value, String> {
    if app_id.trim().is_empty() || app_secret.trim().is_empty() {
        return Err("缺少飞书应用 App ID / App Secret".into());
    }
    if refresh_token.trim().is_empty() {
        return Err("缺少 refresh_token，请重新授权飞书账号".into());
    }
    let body = serde_json::json!({
        "grant_type": "refresh_token",
        "client_id": app_id.trim(),
        "client_secret": app_secret.trim(),
        "refresh_token": refresh_token.trim(),
    });
    feishu_post_json("https://open.feishu.cn/open-apis/authen/v2/oauth/token", body).await
}

/// 获取应用身份 tenant_access_token（未做用户授权时的兜底）
#[tauri::command]
async fn feishu_tenant_token(app_id: String, app_secret: String) -> Result<serde_json::Value, String> {
    if app_id.trim().is_empty() || app_secret.trim().is_empty() {
        return Err("请先填写飞书应用的 App ID 和 App Secret".into());
    }
    let body = serde_json::json!({ "app_id": app_id.trim(), "app_secret": app_secret.trim() });
    feishu_post_json("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", body).await
}

/// 本机回环监听飞书 OAuth 回调，拿到授权码后返回（只监听 127.0.0.1 指定端口，单次请求）
#[tauri::command]
async fn wait_feishu_oauth(
    port: Option<u16>,
    timeout_secs: Option<u64>,
    path: Option<String>,
) -> Result<serde_json::Value, String> {
    let port = port.unwrap_or(17832);
    let timeout = Duration::from_secs(timeout_secs.unwrap_or(300).clamp(10, 900));
    let want_path = path.unwrap_or_else(|| "/feishu-callback".to_string());
    tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("无法监听本机端口 {}（可能被占用）：{}", port, e))?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let started = std::time::Instant::now();
        loop {
            if started.elapsed() > timeout {
                return Err("飞书授权超时，请重新点击授权".into());
            }
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
                    let mut buf = [0u8; 8192];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let target = req
                        .lines()
                        .next()
                        .unwrap_or("")
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or("/")
                        .to_string();
                    if !target.starts_with(&want_path) {
                        let _ = stream.write_all(
                            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        continue;
                    }
                    let mut code = String::new();
                    let mut err = String::new();
                    if let Some(q) = target.split('?').nth(1) {
                        for kv in q.split('&') {
                            let mut it = kv.splitn(2, '=');
                            let k = it.next().unwrap_or("");
                            let raw_v = it.next().unwrap_or("");
                            let v = urlencoding::decode(raw_v)
                                .map(|c| c.into_owned())
                                .unwrap_or_else(|_| raw_v.to_string());
                            if k == "code" {
                                code = v;
                            } else if k == "error" || k == "error_description" || k == "msg" {
                                if !v.is_empty() {
                                    err = v;
                                }
                            }
                        }
                    }
                    let ok = !code.is_empty();
                    let body = if ok {
                        "<!doctype html><meta charset=utf-8><title>飞书授权成功</title><body style=\"font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#1f2329\"><div style=\"text-align:center\"><h2>飞书授权成功</h2><p>可以关闭此页面，返回云猫笔记继续使用。</p></div></body>"
                    } else {
                        "<!doctype html><meta charset=utf-8><title>飞书授权失败</title><body style=\"font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#1f2329\"><div style=\"text-align:center\"><h2>飞书授权未完成</h2><p>未获取到授权码，请返回云猫笔记重试。</p></div></body>"
                    };
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.as_bytes().len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                    let _ = stream.flush();
                    return Ok(serde_json::json!({ "code": code, "error": if ok { "" } else { err.as_str() } }));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(e) => return Err(format!("授权回调监听失败: {e}")),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 调用飞书开放平台画板接口，将 whiteboard_id 导出为图片 data URL
#[tauri::command]
async fn feishu_whiteboard_image(whiteboard_id: String, access_token: String) -> Result<String, String> {
    let id = whiteboard_id.trim();
    if id.is_empty() || id.len() > 128 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("画板 Token 格式不正确".into());
    }
    let token = access_token.trim();
    if token.is_empty() {
        return Err("未获取到飞书访问令牌，请先在设置中授权飞书".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let url = format!(
        "https://open.feishu.cn/open-apis/board/v1/whiteboards/{}/download_as_image",
        id
    );
    let resp = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", token))
        .header("Accept", "image/png, image/jpeg, image/webp, image/svg+xml;q=0.9, */*;q=0.1")
        .header("User-Agent", "CloudCat/1.0")
        .send()
        .await
        .map_err(|e| format!("获取飞书画板图片失败: {e}"))?;
    let status = resp.status();
    let ctype = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    if !status.is_success() || ctype.contains("application/json") {
        let text = resp.text().await.unwrap_or_default();
        return Err(feishu_http_err(status, &text));
    }
    if let Some(len) = resp.content_length() {
        if len > 30 * 1024 * 1024 {
            return Err("画板图片超过 30MB".into());
        }
    }
    let bytes = resp.bytes().await.map_err(|e| format!("读取画板图片失败: {e}"))?;
    if bytes.is_empty() {
        return Err("飞书返回了空图片".into());
    }
    if bytes.len() > 30 * 1024 * 1024 {
        return Err("画板图片超过 30MB".into());
    }
    let mime = if ctype.starts_with("image/") {
        ctype.split(';').next().unwrap_or("image/png").trim().to_string()
    } else if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        "image/png".to_string()
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg".to_string()
    } else if bytes.starts_with(b"GIF8") {
        "image/gif".to_string()
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp".to_string()
    } else {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(200)]).to_lowercase();
        if head.contains("<svg") || head.starts_with("<?xml") {
            "image/svg+xml".to_string()
        } else {
            "image/png".to_string()
        }
    };
    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes.as_ref());
    Ok(format!("data:{};base64,{}", mime, b64))
}

/* ---------------- 在线图标库：Iconify / iconfont 搜索 ---------------- */

const ICONIFY_CURATED: &[&str] = &[
    "mdi:home", "mdi:account", "mdi:star-outline", "mdi:heart-outline", "mdi:cog-outline",
    "mdi:magnify", "mdi:bell-outline", "mdi:calendar-outline", "mdi:check-circle-outline",
    "mdi:close", "mdi:plus", "mdi:pencil-outline", "mdi:trash-can-outline", "mdi:folder-outline",
    "mdi:file-document-outline", "mdi:link-variant", "mdi:image-outline", "mdi:email-outline",
    "mdi:lock-outline", "mdi:eye-outline", "mdi:download", "mdi:upload", "mdi:arrow-right",
    "mdi:chevron-right", "mdi:information-outline", "mdi:alert-outline", "mdi:help-circle-outline",
    "mdi:clock-outline", "mdi:tag-outline", "mdi:flag-outline", "mdi:bookmark-outline",
    "mdi:weather-sunny", "mdi:weather-night", "mdi:coffee-outline", "mdi:book-open-outline",
    "mdi:code-tags", "mdi:web", "mdi:cloud-outline", "mdi:database-outline",
    "mdi:lightbulb-outline", "mdi:rocket-launch-outline", "mdi:palette-outline",
    "mdi:briefcase-outline", "mdi:chart-bar", "mdi:message-text-outline", "mdi:paperclip",
    "mdi:map-marker-outline", "mdi:camera-outline", "mdi:music-note", "mdi:video-outline",
    "mdi:gift-outline", "mdi:cart-outline", "mdi:school-outline", "mdi:phone-outline",
    "mdi:send-outline", "mdi:share-variant-outline", "mdi:refresh", "mdi:filter-outline",
    "mdi:sort", "mdi:menu", "mdi:dots-horizontal", "mdi:circle-outline",
    "mdi:checkbox-marked-circle-outline", "mdi:cat", "mdi:dog-side"
];

fn iconify_valid_part(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

async fn iconify_search(
    client: &reqwest::Client,
    query: &str,
    page: usize,
    size: usize,
) -> Result<serde_json::Value, String> {
    let start = (page - 1).saturating_mul(size);
    let mut has_more = false;
    let ids: Vec<String> = if query.is_empty() {
        let all: Vec<String> = ICONIFY_CURATED.iter().map(|s| s.to_string()).collect();
        has_more = start + size < all.len();
        all.into_iter().skip(start).take(size).collect()
    } else {
        let url = format!(
            "https://api.iconify.design/search?query={}&limit={}&start={}",
            urlencoding::encode(query),
            size,
            start
        );
        let resp = client
            .get(&url)
            .header("User-Agent", "CloudCat/1.0")
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| format!("Iconify 搜索请求失败: {e}"))?;
        let status = resp.status();
        let text = resp.text().await.map_err(|e| format!("读取 Iconify 响应失败: {e}"))?;
        if !status.is_success() {
            return Err(format!("Iconify 搜索失败（HTTP {}）：{}", status.as_u16(), text.chars().take(160).collect::<String>()));
        }
        let v: serde_json::Value = serde_json::from_str(&text)
            .map_err(|_| "Iconify 返回格式异常".to_string())?;
        let total = v.get("total").and_then(|x| x.as_u64()).unwrap_or(0) as usize;
        let list: Vec<String> = v
            .get("icons")
            .and_then(|x| x.as_array())
            .map(|arr| arr.iter().filter_map(|x| x.as_str()).map(|x| x.to_string()).collect())
            .unwrap_or_default();
        let len = list.len();
        if len > 0 && (len >= size || start + len < total) { has_more = start + len < total; }
        list.into_iter().take(size).collect()
    };

    // 按 prefix 分组批量取 SVG，减少请求数
    let mut groups: Vec<(String, Vec<String>)> = Vec::new();
    for id in &ids {
        if let Some((prefix, name)) = id.split_once(':') {
            if !iconify_valid_part(prefix) || !iconify_valid_part(name) { continue; }
            if let Some(g) = groups.iter_mut().find(|g| g.0 == prefix) {
                if !g.1.contains(&name.to_string()) { g.1.push(name.to_string()); }
            } else {
                groups.push((prefix.to_string(), vec![name.to_string()]));
            }
        }
    }
    let mut svgs: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for (prefix, names) in &groups {
        let one = names.iter().map(|n| urlencoding::encode(n).into_owned()).collect::<Vec<_>>().join(",");
        let url = format!("https://api.iconify.design/{}.json?icons={}", prefix, one);
        let resp = match client.get(&url).header("User-Agent", "CloudCat/1.0").send().await {
            Ok(r) => r,
            Err(_) => continue,
        };
        if !resp.status().is_success() { continue; }
        let text = match resp.text().await { Ok(t) => t, Err(_) => continue };
        let v: serde_json::Value = match serde_json::from_str(&text) { Ok(v) => v, Err(_) => continue };
        let dw = v.get("width").and_then(|x| x.as_f64()).unwrap_or(24.0);
        let dh = v.get("height").and_then(|x| x.as_f64()).unwrap_or(24.0);
        if let Some(icons) = v.get("icons").and_then(|x| x.as_object()) {
            for name in names {
                if let Some(ic) = icons.get(name) {
                    let iw = ic.get("width").and_then(|x| x.as_f64()).unwrap_or(dw);
                    let ih = ic.get("height").and_then(|x| x.as_f64()).unwrap_or(dh);
                    let body = ic.get("body").and_then(|x| x.as_str()).unwrap_or("");
                    if body.is_empty() { continue; }
                    let svg = format!(
                        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {} {}\">{}</svg>",
                        iw, ih, body
                    );
                    svgs.insert(format!("{}:{}", prefix, name), svg);
                }
            }
        }
    }
    let mut items = Vec::new();
    for id in &ids {
        if let Some(svg) = svgs.get(id) {
            let name = id.split_once(':').map(|x| x.1).unwrap_or(id.as_str());
            items.push(serde_json::json!({
                "id": format!("iconify:{}", id),
                "name": name,
                "source": "iconify",
                "svg": svg
            }));
        }
    }
    Ok(serde_json::json!({ "items": items, "hasMore": has_more, "page": page }))
}

async fn iconfont_search(
    client: &reqwest::Client,
    query: &str,
    page: usize,
    size: usize,
) -> Result<serde_json::Value, String> {
    let q = if query.trim().is_empty() { "home" } else { query.trim() };
    let ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    let home = client
        .get("https://www.iconfont.cn/")
        .header("User-Agent", ua)
        .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
        .send()
        .await
        .map_err(|e| format!("iconfont 连接失败: {e}"))?;
    let mut ctoken = String::new();
    for h in home.headers().get_all("set-cookie").iter() {
        if let Ok(s) = h.to_str() {
            for part in s.split(';') {
                let part = part.trim();
                if let Some(v) = part.strip_prefix("ctoken=") {
                    if !v.is_empty() { ctoken = v.to_string(); }
                }
            }
        }
    }
    let _ = home.text().await;
    if ctoken.is_empty() {
        return Err("iconfont 未能获取会话令牌（ctoken），请稍后重试".into());
    }
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let form = format!(
        "q={}&sortType=updated_at&page={}&pageSize={}&sType=&fromCollection=-1&fills=&t={}&ctoken={}",
        urlencoding::encode(q),
        page,
        size,
        ts,
        urlencoding::encode(&ctoken)
    );
    let referer = format!("https://www.iconfont.cn/search/index?searchType=icon&q={}", urlencoding::encode(q));
    let resp = client
        .post("https://www.iconfont.cn/api/icon/search.json")
        .header("User-Agent", ua)
        .header("Accept", "application/json, text/plain, */*")
        .header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
        .header("Origin", "https://www.iconfont.cn")
        .header("Referer", referer)
        .header("x-csrf-token", &ctoken)
        .header("x-requested-with", "XMLHttpRequest")
        .header("Cookie", format!("ctoken={}", ctoken))
        .body(form)
        .send()
        .await
        .map_err(|e| format!("iconfont 搜索请求失败: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| format!("读取 iconfont 响应失败: {e}"))?;
    if !status.is_success() {
        return Err(format!("iconfont 搜索失败（HTTP {}）", status.as_u16()));
    }
    let v: serde_json::Value = serde_json::from_str(&text)
        .map_err(|_| "iconfont 返回格式异常（可能触发了风控）".to_string())?;
    if v.get("code").and_then(|x| x.as_i64()) != Some(200) {
        let msg = v.get("message").or_else(|| v.get("msg")).and_then(|x| x.as_str()).unwrap_or("接口返回异常");
        return Err(format!("iconfont 搜索失败：{}", msg));
    }
    let arr = v
        .get("data")
        .and_then(|d| d.get("icons"))
        .and_then(|x| x.as_array())
        .cloned()
        .unwrap_or_default();
    let total = v
        .get("data")
        .and_then(|d| d.get("count").or_else(|| d.get("total")))
        .and_then(|x| x.as_u64())
        .unwrap_or(arr.len() as u64) as usize;
    let mut items = Vec::new();
    for ic in &arr {
        let id = ic.get("id").and_then(|x| x.as_u64()).map(|x| x.to_string()).unwrap_or_default();
        let name = ic.get("name").and_then(|x| x.as_str()).unwrap_or("icon").to_string();
        let svg = ic.get("show_svg").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if id.is_empty() || svg.is_empty() { continue; }
        items.push(serde_json::json!({
            "id": format!("iconfont:{}", id),
            "name": name,
            "source": "iconfont",
            "svg": svg
        }));
        if items.len() >= size { break; }
    }
    let has_more = items.len() >= size && page.saturating_mul(size) < total.max(size);
    Ok(serde_json::json!({ "items": items, "hasMore": has_more, "page": page }))
}

#[tauri::command]
async fn icon_search(
    source: String,
    query: String,
    page: Option<u32>,
    page_size: Option<u32>,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let p = page.unwrap_or(1).max(1) as usize;
    let size = page_size.unwrap_or(48).clamp(8, 60) as usize;
    match source.as_str() {
        "iconify" => iconify_search(&client, query.trim(), p, size).await,
        "iconfont" => iconfont_search(&client, query.trim(), p, size).await,
        _ => Err("不支持的图标库".into()),
    }
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> oss::OssConfig {
    load_config(&state.config_path)
}

#[tauri::command]
fn save_config(state: State<'_, AppState>, config: oss::OssConfig) -> Result<(), String> {
    save_config_to(&state.config_path, &config)
}

#[tauri::command]
async fn backup_now(state: State<'_, AppState>) -> Result<String, String> {
    run_backup(&state).await
}

#[tauri::command]
fn get_status(state: State<'_, AppState>) -> serde_json::Value {
    let cfg = load_config(&state.config_path);
    serde_json::json!({
        "dbPath": state.db_path.to_string_lossy(),
        "dbSize": db::db_size(&state.db_path),
        "lastBackup": state.last_backup.lock().ok().and_then(|g| *g),
        "ossReady": cfg.is_ready(),
        "autoIntervalMin": cfg.auto_interval_min,
        "syncMode": if cfg.sync_mode.is_empty() { "lan" } else { cfg.sync_mode.as_str() },
        "syncPrefix": cfg.sync_prefix(),
        "syncAuto": cfg.sync_auto,
    })
}

/// 从旧数据库（浏览器方案生成的 cloudcat.db）导入全部笔记。
/// 只读源库的 state 并写入当前库，不需要重启应用。
#[tauri::command]
fn import_db(state: State<'_, AppState>, path: String) -> Result<usize, String> {
    let src = rusqlite::Connection::open(&path)
        .map_err(|e| format!("打开源数据库失败: {e}"))?;
    let json: String = src
        .query_row(
            "SELECT value FROM app_state WHERE key = 'state'",
            [],
            |r| r.get(0),
        )
        .map_err(|_| "这个文件里没有笔记数据（可能不是云猫笔记的数据库）".to_string())?;
    let parsed: serde_json::Value =
        serde_json::from_str(&json).map_err(|e| format!("数据格式异常: {e}"))?;
    let n = parsed
        .get("docs")
        .and_then(|d| d.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    if n == 0 {
        return Err("源数据库里没有任何文档".into());
    }
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::save_state(&conn, &json)?;
    Ok(n)
}

/// 前端初始化完成后回报一次运行状态，用于自检界面是否真的渲染出来。
#[tauri::command]
fn report_ready(state: State<'_, AppState>, payload: String) -> Result<(), String> {
    let path = state.data_dir.join("ready.json");
    std::fs::write(&path, payload).map_err(|e| e.to_string())
}

/// 启动探针专用通道，和前端自检分开写，避免互相覆盖。
#[tauri::command]
fn report_probe(state: State<'_, AppState>, payload: String) -> Result<(), String> {
    let path = state.data_dir.join("probe.json");
    std::fs::write(&path, payload).map_err(|e| e.to_string())
}

/// 端到端自测结果
#[tauri::command]
fn report_e2e(state: State<'_, AppState>, payload: String) -> Result<(), String> {
    let path = state.data_dir.join("e2e-result.json");
    std::fs::write(&path, payload).map_err(|e| e.to_string())
}

/* 用系统默认浏览器/程序打开链接（外链跳转用） */
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let u = url.trim().to_string();
    if !(u.starts_with("http://") || u.starts_with("https://") || u.starts_with("mailto:")) {
        return Err("只允许打开 http/https/mailto 链接".into());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(&u).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd").args(["/C", "start", "", &u]).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(&u).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* 用系统默认应用打开本地附件（预览按钮） */
fn open_with_os(target: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(target).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd").args(["/C", "start", "", target]).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(target).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let p = std::path::PathBuf::from(path.trim());
    if !p.exists() {
        return Err("附件文件不存在".into());
    }
    open_with_os(p.to_string_lossy().as_ref())
}

#[tauri::command]
fn open_data(name: String, data: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|e| format!("附件数据无效: {e}"))?;
    let safe: String = name.chars()
        .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let dir = std::env::temp_dir().join("yunmao-open");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let p = dir.join(if safe.is_empty() { "attachment" } else { &safe });
    std::fs::write(&p, bytes).map_err(|e| e.to_string())?;
    open_with_os(p.to_string_lossy().as_ref())
}

#[tauri::command]
fn open_data_dir(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.data_dir.to_string_lossy().to_string();
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(&dir).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer").arg(&dir).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(&dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn register_global_hotkey(enabled: bool, shortcut: String) -> Result<(), String> {
    hotkey::register(enabled, &shortcut)
}

/* ---------------- 手机同步二维码（局域网只读快照服务） ---------------- */

#[tauri::command]
fn begin_save(state: State<'_, AppState>) -> Result<(), String> {
    state.saving.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
fn end_save(state: State<'_, AppState>) -> Result<(), String> {
    state.saving.store(false, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
async fn sync_v2_upload_oss(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let cfg = load_config(&state.config_path);
    if !cfg.is_ready() {
        return Err("尚未配置 OSS（endpoint / bucket / AccessKey）".into());
    }
    // 串行化上传（自动上传与手动上传可能同时触发），避免并发写乱 seq/current.json
    let _upload_guard = state.oss_upload_lock.lock().await;
    // 等待前端正在进行的保存结束后，再在锁内做一次一致性只读快照
    let start = std::time::Instant::now();
    while state.saving.load(Ordering::Relaxed) && start.elapsed() < Duration::from_secs(5) {
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
    let snap = {
        let conn = state.conn.lock().map_err(|e| e.to_string())?;
        sync_v2::load_snapshot_from_conn(&conn)?
    };
    let res = oss::upload_sync(&cfg, &snap, &state.data_dir).await?;
    Ok(res)
}

#[tauri::command]
fn sync_v2_oss_status(state: State<'_, AppState>) -> serde_json::Value {
    let cfg = load_config(&state.config_path);
    oss::sync_status(&cfg, &state.data_dir)
}

#[tauri::command]
async fn sync_v2_check_oss(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let cfg = load_config(&state.config_path);
    oss::check_sync_target(&cfg, &state.data_dir).await
}

#[tauri::command]
fn sync_v2_local_network_info(state: State<'_, AppState>) -> serde_json::Value {
    let hosts = sync_server::local_ipv4s();
    let running = state.sync_server.lock().ok().and_then(|g| {
        g.as_ref().map(|s| serde_json::json!({"port": s.port, "hosts": s.hosts, "url": s.url, "urls": s.urls}))
    });
    serde_json::json!({"hosts": hosts, "server": running})
}

#[tauri::command]
fn start_qr_sync(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let mut guard = state.sync_server.lock().map_err(|e| e.to_string())?;
    if let Some(old) = guard.take() {
        drop(old);
    }
    let srv = sync_server::start_with_saving(
        state.db_path.clone(),
        state.data_dir.clone(),
        state.saving.clone(),
    )?;
    let url = srv.url.clone();
    let port = srv.port;
    let token = srv.token.clone();
    let hosts = srv.hosts.clone();
    let urls = srv.urls.clone();
    *guard = Some(srv);
    Ok(serde_json::json!({
        "ok": true,
        "url": url,
        "urls": urls,
        "hosts": hosts,
        "port": port,
        "token": token,
        "lan": hosts.iter().any(|h| h != "127.0.0.1")
    }))
}

#[tauri::command]
fn stop_qr_sync(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.sync_server.lock().map_err(|e| e.to_string())?;
    if let Some(old) = guard.take() {
        drop(old);
    }
    Ok(())
}

/* ---------------- 待办系统通知 ---------------- */

#[tauri::command]
fn notify_todo(title: String, subtitle: Option<String>, body: Option<String>, task_id: Option<String>, sound: Option<bool>) -> Result<(), String> {
    notify::deliver(
        &title,
        subtitle.as_deref().unwrap_or(""),
        body.as_deref().unwrap_or(""),
        task_id.as_deref().unwrap_or(""),
        sound.unwrap_or(true),
    )
}

#[tauri::command]
fn schedule_todo_notifications(items: Vec<notify::ScheduledTodoNotification>) -> Result<usize, String> {
    notify::replace_scheduled(items)
}

/* ---------------- 启动 ---------------- */

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // macOS：常规激活策略，Dock 显示应用图标（圆角蓝底白猫）。
            // 之前为避免状态栏空白方块用了 Accessory，把 Dock 图标也一起隐藏了；
            // 空白方块的真因是 trayIcon 被当模板图渲染（配置已删除），无需再隐藏 Dock。
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);
            let handle = app.handle().clone();
            hotkey::init(handle.clone());
            notify::init(handle.clone());

            // 数据目录：标准应用数据目录，跨平台一致
            let data_dir = handle
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            std::fs::create_dir_all(&data_dir).ok();
            let db_path = db::db_path(&data_dir);
            let config_path = data_dir.join("oss-config.json");

            // 首次启动：尝试从当前工作目录带入现有数据库，实现无痛迁移
            if !db_path.exists() {
                let cwd_db = PathBuf::from("cloudcat.db");
                if cwd_db.exists() {
                    let _ = std::fs::copy(&cwd_db, &db_path);
                }
            }

            let conn = db::open(&db_path).map_err(|e| format!("初始化数据库失败: {e}"))?;
            // 配置文件也从项目目录带过来
            if !config_path.exists() {
                if let Ok(s) = std::fs::read_to_string("oss-config.json") {
                    let _ = std::fs::write(&config_path, s);
                }
            }

            app.manage(AppState {
                conn: Mutex::new(conn),
                data_dir: data_dir.clone(),
                db_path,
                config_path: config_path.clone(),
                last_backup: Mutex::new(None),
                sync_server: Mutex::new(None),
                saving: Arc::new(AtomicBool::new(false)),
                oss_upload_lock: tokio::sync::Mutex::new(()),
            });

            // 菜单栏托盘图标已按需求移除：
            // 彩色应用图标在 macOS 状态栏会被当模板图渲染成空白方块，且与 Dock 图标重复。
            // 关窗仍走 hide（见 on_window_event），点 Dock 图标即可唤回窗口。

            // 定时自动备份
            let h2 = handle.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let interval_min = {
                        let st = h2.state::<AppState>();
                        let cfg = load_config(&st.config_path);
                        cfg.auto_interval_min
                    };
                    if interval_min == 0 {
                        tokio::time::sleep(Duration::from_secs(60)).await;
                        continue;
                    }
                    tokio::time::sleep(Duration::from_secs(interval_min as u64 * 60)).await;
                    let st = h2.state::<AppState>();
                    let cfg = load_config(&st.config_path);
                    if !cfg.is_ready() {
                        continue;
                    }
                    match run_backup(&st).await {
                        Ok(k) => {
                            let _ = h2.emit("backup-done", serde_json::json!({"ok": true, "key": k, "auto": true}));
                        }
                        Err(e) => {
                            let _ = h2.emit("backup-done", serde_json::json!({"ok": false, "error": e, "auto": true}));
                        }
                    }
                }
            });

            // 端到端自测：环境变量或数据目录里的 .run-e2e 标记文件都能触发。
            // 用标记文件是为了能用 `open` 启动（窗口会激活，选区操作才稳定）。
            let e2e_flag = data_dir.join(".run-e2e");
            let e2e_by_flag = e2e_flag.exists();
            if e2e_by_flag {
                let _ = std::fs::remove_file(&e2e_flag);
            }
            if std::env::var("CLOUDCAT_E2E").is_ok() || e2e_by_flag {
                if let Some(w) = app.get_webview_window("main") {
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(2500));
                        // 必须先让窗口获得焦点：WKWebView 在失焦状态下做选区/execCommand
                        // 容易卡死，测试会随机停在某个编辑用例上。
                        let _ = w.show();
                        let _ = w.set_focus();
                        let _ = w.unminimize();
                        std::thread::sleep(std::time::Duration::from_millis(1200));
                        match w.eval(E2E_SCRIPT) {
                            Ok(_) => eprintln!("[E2E] 测试脚本已注入"),
                            Err(e) => eprintln!("[E2E] 注入失败: {e}"),
                        }
                    });
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // 关闭窗口时收到托盘，而不是退出
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            put_state,
            get_config,
            save_config,
            backup_now,
            get_status,
            open_url,
            open_path,
            open_data,
            open_data_dir,
            import_db,
            report_ready,
            report_probe,
            report_e2e,
            save_asset,
            put_doc_content,
            del_doc_content,
            get_doc_contents,
            put_doc_revisions,
            del_doc_revisions,
            get_doc_revisions,
            compact_db,
            fetch_image,
            caldav_request,
            feishu_oauth_exchange,
            feishu_oauth_refresh,
            feishu_tenant_token,
            wait_feishu_oauth,
            feishu_whiteboard_image,
            icon_search,
            register_global_hotkey,
            notify_todo,
            schedule_todo_notifications,
            begin_save,
            end_save,
            start_qr_sync,
            stop_qr_sync,
            sync_v2_upload_oss,
            sync_v2_oss_status,
            sync_v2_check_oss,
            sync_v2_local_network_info,
            update::github_latest_release,
            update::github_download_update
        ])
        .build(tauri::generate_context!())
        .expect("启动云猫笔记失败")
        .run(|app_handle, event| {
            // 没有托盘图标之后，关窗只是 hide；点 Dock 图标（Reopen）要把窗口重新显示出来，
            // 否则用户会以为应用卡死、窗口再也找不回来。
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows, .. } = event {
                if !has_visible_windows {
                    if let Some(w) = app_handle.get_webview_window("main") {
                        let _ = w.show();
                        let _ = w.set_focus();
                        let _ = w.unminimize();
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (&app_handle, &event);
        });
}
