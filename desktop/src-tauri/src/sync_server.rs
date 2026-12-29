use base64::Engine;
use flate2::write::GzEncoder;
use flate2::Compression;
use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub struct SyncHandle {
    pub port: u16,
    pub token: String,
    pub url: String,
    pub hosts: Vec<String>,
    pub urls: Vec<String>,
    stop: Arc<AtomicBool>,
}

impl Drop for SyncHandle {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// 收集本机所有可用的私有 IPv4（优先 192.168/10/172.16-31），用于二维码与多网卡兜底。
pub fn local_ipv4s() -> Vec<String> {
    let mut ips: Vec<String> = Vec::new();
    let mut push = |ip: String| {
        if ip.is_empty() || ip == "127.0.0.1" || ip.starts_with("169.254.") || ip == "0.0.0.0" { return; }
        if !ips.contains(&ip) { ips.push(ip); }
    };
    #[cfg(unix)]
    unsafe {
        let mut ifap: *mut libc::ifaddrs = std::ptr::null_mut();
        if libc::getifaddrs(&mut ifap) == 0 && !ifap.is_null() {
            let mut cur = ifap;
            while !cur.is_null() {
                let ifa = &*cur;
                if !ifa.ifa_addr.is_null() {
                    let family = (*ifa.ifa_addr).sa_family as i32;
                    if family == libc::AF_INET {
                        let sa = &*(ifa.ifa_addr as *const libc::sockaddr_in);
                        let addr = u32::from_be(sa.sin_addr.s_addr);
                        let ip = std::net::Ipv4Addr::from(addr).to_string();
                        let name = if !ifa.ifa_name.is_null() {
                            std::ffi::CStr::from_ptr(ifa.ifa_name).to_string_lossy().to_string()
                        } else { String::new() };
                        let down = name.starts_with("lo") || name.starts_with("utun") || name.starts_with("awdl") || name.starts_with("llw") || name.starts_with("bridge");
                        if !down { push(ip); }
                    }
                }
                cur = (*cur).ifa_next;
            }
            libc::freeifaddrs(ifap);
        }
    }
    // UDP connect 拿默认出口 IP（通常是 Wi‑Fi 所在网卡，放第一位）
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip();
                if !ip.is_loopback() && !ip.is_unspecified() {
                    let s = ip.to_string();
                    if let Some(pos) = ips.iter().position(|x| x == &s) {
                        ips.remove(pos);
                    }
                    ips.insert(0, s);
                }
            }
        }
    }
    ips.sort_by_key(|ip| {
        if ip.starts_with("192.168.") { 0 }
        else if ip.starts_with("10.") { 1 }
        else if ip.starts_with("172.") { 2 }
        else { 3 }
    });
    if ips.is_empty() { ips.push("127.0.0.1".to_string()); }
    ips
}

#[allow(dead_code)]
pub fn local_ip() -> String {
    local_ipv4s().into_iter().next().unwrap_or_else(|| "127.0.0.1".to_string())
}

fn make_url(ip: &str, port: u16, token: &str) -> String {
    format!("http://{}:{}/sync?token={}", ip, port, token)
}

pub fn start(db_path: PathBuf, data_dir: PathBuf) -> Result<SyncHandle, String> {
    start_with_saving(db_path, data_dir, Arc::new(AtomicBool::new(false)))
}

/// 启动局域网同步服务；`saving` 为 true 时请求会短暂等待，尽量避开前端一次保存的多条写入之间。
pub fn start_with_saving(db_path: PathBuf, data_dir: PathBuf, saving: Arc<AtomicBool>) -> Result<SyncHandle, String> {
    let listener = TcpListener::bind("0.0.0.0:0").map_err(|e| format!("启动局域网同步服务失败：{e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let token = format!("{:x}{:x}", nanos, std::process::id());
    let hosts = local_ipv4s();
    let primary = hosts.first().cloned().unwrap_or_else(|| "127.0.0.1".to_string());
    let url = make_url(&primary, port, &token);
    let urls: Vec<String> = hosts.iter().map(|ip| make_url(ip, port, &token)).collect();
    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let token_thread = token.clone();

    std::thread::spawn(move || {
        loop {
            if stop_thread.load(Ordering::Relaxed) {
                break;
            }
            match listener.accept() {
                Ok((mut stream, _)) => {
                    // macOS/BSD 上 accept() 出来的 socket 会继承监听 socket 的 O_NONBLOCK；
                    // 不清掉的话，手机 HttpURLConnection 把请求头和请求体分两次发送时，
                    // 服务端读完请求头后立刻读到 EAGAIN（os error 35），导致 POST /api/v2/plan 失败。
                    let _ = stream.set_nonblocking(false);
                    // 每个连接独立线程处理，避免一个慢客户端（或大快照下载）阻塞后续请求
                    let db = db_path.clone();
                    let data = data_dir.clone();
                    let tok = token_thread.clone();
                    let saving_flag = saving.clone();
                    let _ = std::thread::Builder::new()
                        .name("qr-sync-conn".into())
                        .spawn(move || {
                            let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
                            let _ = stream.set_write_timeout(Some(Duration::from_secs(120)));
                            let _ = stream.set_nodelay(true);
                            let _ = handle_connection(&mut stream, &db, &data, &tok, &saving_flag);
                        });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(80));
                }
                Err(_) => {
                    std::thread::sleep(Duration::from_millis(150));
                }
            }
        }
    });

    Ok(SyncHandle { port, token, url, hosts, urls, stop })
}

fn wait_not_saving(saving: &AtomicBool) {
    let start = std::time::Instant::now();
    while saving.load(Ordering::Relaxed) && start.elapsed() < Duration::from_secs(4) {
        std::thread::sleep(Duration::from_millis(25));
    }
}

struct HttpRequest {
    method: String,
    path: String,
    query: String,
    headers: String,
    body: Vec<u8>,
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
                if req.len() > 64 * 1024 {
                    return Err("请求头过大".into());
                }
            }
            Err(e) => return Err(format!("读取请求失败：{e}")),
        }
    }
    let head = String::from_utf8_lossy(&req[..head_end]).to_string();
    let mut content_length = 0usize;
    for line in head.lines() {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse::<usize>().unwrap_or(0);
            }
        }
    }
    if content_length > 64 * 1024 * 1024 {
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
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target.to_string(), String::new()),
    };
    Ok(Some(HttpRequest { method, path, query, headers: head, body }))
}

fn handle_connection(
    stream: &mut TcpStream,
    db_path: &Path,
    data_dir: &Path,
    token: &str,
    saving: &AtomicBool,
) -> Result<(), String> {
    // 双保险：无论调用方如何创建连接，进入协议处理前都切回阻塞模式
    let _ = stream.set_nonblocking(false);
    let req = match read_request(stream) {
        Ok(Some(r)) => r,
        Ok(None) => return Ok(()),
        Err(e) => {
            write_json(stream, 400, &serde_json::json!({"ok": false, "error": e}));
            return Ok(());
        }
    };
    let accept_gzip = req.headers.lines().any(|line| {
        let l = line.to_ascii_lowercase();
        l.starts_with("accept-encoding:") && l.contains("gzip")
    });
    if req.method == "OPTIONS" {
        write_response(stream, 204, "text/plain; charset=utf-8", b"", &[]);
        return Ok(());
    }
    if req.path == "/api/ping" {
        write_json(stream, 200, &serde_json::json!({
            "ok": true,
            "app": "yunmao-qr-sync",
            "syncVersions": [1, 2],
            "serverTime": chrono::Utc::now().timestamp_millis()
        }));
        return Ok(());
    }
    if req.path == "/" || req.path == "/index.html" {
        let html = "<!doctype html><meta charset=utf-8><title>云猫笔记 · 手机同步</title><body style=\"font-family:-apple-system,'PingFang SC',sans-serif;padding:32px;line-height:1.7\"><h2>云猫笔记 · 手机同步服务运行中</h2><p>请打开手机端云猫笔记，在「设置 → 手机同步 → 扫一扫」扫描电脑端显示的二维码。</p></body>";
        write_response(stream, 200, "text/html; charset=utf-8", html.as_bytes(), &[]);
        return Ok(());
    }
    if req.path == "/api/v2/plan" {
        if req.method != "POST" {
            write_json(stream, 405, &serde_json::json!({"ok": false, "error": "method not allowed"}));
            return Ok(());
        }
        let params = parse_query(&req.query);
        let got = params.get("token").map(|s| s.as_str()).unwrap_or("");
        if got != token {
            write_json(stream, 403, &serde_json::json!({"ok": false, "error": "同步码已失效，请在电脑端重新生成"}));
            return Ok(());
        }
        let body: Value = match serde_json::from_slice(&req.body) {
            Ok(v) => v,
            Err(e) => {
                write_json(stream, 400, &serde_json::json!({"ok": false, "error": format!("请求格式错误：{e}")}));
                return Ok(());
            }
        };
        let base: std::collections::BTreeMap<String, String> = body
            .get("base")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        let local: Option<std::collections::BTreeMap<String, String>> = body
            .get("local")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok());
        let bootstrap = body.get("bootstrap").and_then(|v| v.as_bool()).unwrap_or(false);
        let images = body.get("images").and_then(|v| v.as_bool()).unwrap_or(true);
        let with_kb_meta = body.get("withKbMeta").and_then(|v| v.as_bool()).unwrap_or(false);
        wait_not_saving(saving);
        match crate::sync_v2::build_lan_plan(db_path, data_dir, &base, local.as_ref(), bootstrap, images, with_kb_meta) {
            Ok(plan) => {
                let bytes = serde_json::to_vec(&plan).unwrap_or_default();
                write_snapshot_response(stream, &bytes, accept_gzip);
            }
            Err(e) => {
                write_json(stream, 500, &serde_json::json!({"ok": false, "error": e}));
            }
        }
        return Ok(());
    }
    if req.path == "/sync" || req.path == "/api/snapshot" || req.path == "/api/data" {
        if req.method != "GET" {
            write_json(stream, 405, &serde_json::json!({"ok": false, "error": "method not allowed"}));
            return Ok(());
        }
        let params = parse_query(&req.query);
        let got = params.get("token").map(|s| s.as_str()).unwrap_or("");
        if got != token {
            write_json(stream, 403, &serde_json::json!({"ok": false, "error": "同步码已失效，请在电脑端重新生成"}));
            return Ok(());
        }
        let include_images = match params.get("images").map(|s| s.as_str()) {
            Some("0") | Some("false") | Some("no") => false,
            _ => true,
        };
        wait_not_saving(saving);
        match build_snapshot(db_path, data_dir, include_images) {
            Ok(body) => {
                write_snapshot_response(stream, &body, accept_gzip);
            }
            Err(e) => {
                write_json(stream, 500, &serde_json::json!({"ok": false, "error": e}));
            }
        }
        return Ok(());
    }
    write_json(stream, 404, &serde_json::json!({"ok": false, "error": "not found"}));
    Ok(())
}

fn parse_query(q: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for pair in q.split('&') {
        if pair.is_empty() { continue; }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        let key = urlencoding::decode(k).map(|c| c.into_owned()).unwrap_or_else(|_| k.to_string());
        let val = urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_else(|_| v.to_string());
        out.insert(key, val);
    }
    out
}

fn cors_headers() -> String {
    "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET,POST,OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Accept-Encoding\r\n".to_string()
}

fn write_json(stream: &mut TcpStream, code: u16, val: &Value) {
    let body = serde_json::to_vec(val).unwrap_or_else(|_| b"{\"ok\":false}".to_vec());
    write_response(stream, code, "application/json; charset=utf-8", &body, &[("Cache-Control", "no-store")]);
}

/// 同步快照可能是几十 MB（大库即使不带图片也很大），按客户端能力 gzip 压缩后再发送。
/// 手机 WebView 的 fetch 会自动解压；不支持 gzip 的客户端仍收到原始 JSON。
fn write_snapshot_response(stream: &mut TcpStream, body: &[u8], accept_gzip: bool) {
    if accept_gzip && body.len() >= 512 {
        let mut enc = GzEncoder::new(Vec::new(), Compression::new(5));
        if enc.write_all(body).is_ok() {
            if let Ok(gz) = enc.finish() {
                if gz.len() < body.len() {
                    write_response(
                        stream,
                        200,
                        "application/json; charset=utf-8",
                        &gz,
                        &[
                            ("Cache-Control", "no-store"),
                            ("Content-Encoding", "gzip"),
                            ("Vary", "Accept-Encoding"),
                        ],
                    );
                    return;
                }
            }
        }
    }
    write_response(stream, 200, "application/json; charset=utf-8", body, &[("Cache-Control", "no-store")]);
}

fn write_response(stream: &mut TcpStream, code: u16, content_type: &str, body: &[u8], extra: &[(&str, &str)]) {
    let reason = match code {
        200 => "OK",
        204 => "No Content",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        500 => "Internal Server Error",
        _ => "OK",
    };
    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n{}",
        code,
        reason,
        content_type,
        body.len(),
        cors_headers()
    );
    for (k, v) in extra {
        head.push_str(&format!("{}: {}\r\n", k, v));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    if code != 204 && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn build_snapshot(db_path: &Path, data_dir: &Path, include_images: bool) -> Result<Vec<u8>, String> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(db_path, flags)
        .map_err(|e| format!("读取电脑端数据库失败：{e}"))?;
    let _ = conn.busy_timeout(Duration::from_secs(6));
    let state_json = crate::db::load_state(&conn)?
        .ok_or_else(|| "数据库里还没有笔记数据，请先在电脑端保存一次".to_string())?;
    let mut data: Value = serde_json::from_str(&state_json)
        .map_err(|e| format!("电脑端数据格式异常：{e}"))?;
    if !data.get("docs").map(|v| v.is_array()).unwrap_or(false) {
        return Err("电脑端数据格式异常（缺少 docs）".into());
    }

    let mut contents: HashMap<String, String> = HashMap::new();
    for (k, v) in crate::db::load_kv_prefix(&conn, "doc:")? {
        if let Some(id) = k.strip_prefix("doc:") {
            contents.insert(id.to_string(), v);
        }
    }
    if let Some(docs) = data.get_mut("docs").and_then(|v| v.as_array_mut()) {
        for d in docs.iter_mut() {
            let id = d.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if let Some(html) = contents.get(&id) {
                if let Some(obj) = d.as_object_mut() {
                    obj.insert("content".into(), Value::String(html.clone()));
                }
            } else if !d.get("content").map(|v| v.is_string()).unwrap_or(false) {
                if let Some(obj) = d.as_object_mut() {
                    obj.insert("content".into(), Value::String(String::new()));
                }
            }
        }
    }

    let mut revs: Vec<Value> = Vec::new();
    for (k, v) in crate::db::load_kv_prefix(&conn, "rev:")? {
        if !k.starts_with("rev:") { continue; }
        if let Ok(arr) = serde_json::from_str::<Value>(&v) {
            if let Some(list) = arr.as_array() {
                revs.extend(list.iter().cloned());
            }
        }
    }
    if let Some(obj) = data.as_object_mut() {
        obj.insert("revisions".into(), Value::Array(revs));
    }

    let exported_at = {
        let mut ms = 0u64;
        for p in [db_path.to_path_buf(), PathBuf::from(format!("{}-wal", db_path.to_string_lossy()))] {
            if let Ok(md) = std::fs::metadata(&p) {
                if let Ok(m) = md.modified() {
                    if let Ok(d) = m.duration_since(UNIX_EPOCH) {
                        ms = ms.max(d.as_millis() as u64);
                    }
                }
            }
        }
        if ms == 0 {
            chrono::Utc::now().timestamp_millis() as u64
        } else { ms }
    };
    let exported_str = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(exported_at as i64)
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
        .unwrap_or_else(|| chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true));
    if let Some(obj) = data.as_object_mut() {
        obj.insert("__exportedAt".into(), Value::String(exported_str.clone()));
    }

    let mut cache: HashMap<String, String> = HashMap::new();
    process_value(&mut data, data_dir, include_images, &mut cache);

    let payload = serde_json::json!({
        "app": "cloudcat-notes",
        "version": 1,
        "exportedAt": exported_str,
        "source": "pc-qr",
        "data": data
    });
    serde_json::to_vec(&payload).map_err(|e| e.to_string())
}

fn process_value(v: &mut Value, data_dir: &Path, include_images: bool, cache: &mut HashMap<String, String>) {
    match v {
        Value::String(s) => {
            if include_images {
                if s.contains("asset://localhost/") {
                    *s = inline_assets(s, data_dir, cache);
                }
            } else if s.contains("<img") || s.to_ascii_lowercase().contains("<img") || s.contains("img-blk") || s.contains("asset://localhost/") {
                *s = strip_img_html(s);
            }
        }
        Value::Array(arr) => {
            for it in arr.iter_mut() {
                process_value(it, data_dir, include_images, cache);
            }
        }
        Value::Object(map) => {
            for (_, val) in map.iter_mut() {
                process_value(val, data_dir, include_images, cache);
            }
        }
        _ => {}
    }
}

pub(crate) fn mime_for_path(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

/// 同步素材（图片/附件）大小上限：超过 20MB 的素材默认不参与同步，避免媒体对象膨胀。
pub(crate) const MAX_SYNC_ASSET_BYTES: u64 = 20 * 1024 * 1024;

fn asset_data_url(path: &Path) -> String {
    match std::fs::metadata(path) {
        Ok(meta) if meta.len() > MAX_SYNC_ASSET_BYTES => return String::new(),
        _ => {}
    }
    match std::fs::read(path) {
        Ok(bytes) => {
            let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
            format!("data:{};base64,{}", mime_for_path(path), b64)
        }
        Err(_) => String::new(),
    }
}

/// 把 asset://localhost/... 的原始路径解析成磁盘上的本地文件路径（兼容旧格式与带空格路径）。
pub(crate) fn resolve_asset_path(raw_path: &str, data_dir: &Path) -> Option<PathBuf> {
    let decoded = urlencoding::decode(raw_path)
        .map(|c| c.into_owned())
        .unwrap_or_else(|_| raw_path.to_string());
    let mut candidates: Vec<PathBuf> = Vec::new();
    if decoded.starts_with('/') {
        candidates.push(PathBuf::from(&decoded));
    } else {
        // 兼容单斜杠旧格式：asset://localhost/Users/... → /Users/...
        candidates.push(PathBuf::from(format!("/{}", decoded)));
        candidates.push(data_dir.join(&decoded));
        candidates.push(data_dir.join("assets").join(&decoded));
    }
    // 兼容旧数据：asset://localhost//Users/... 或仅文件名
    candidates.push(data_dir.join("assets").join(raw_path.trim_start_matches('/')));
    candidates.into_iter().find(|p| p.is_file())
}

pub(crate) fn inline_assets(input: &str, data_dir: &Path, cache: &mut HashMap<String, String>) -> String {
    inline_assets_inner(input, data_dir, cache, None)
}

/// OSS 同步专用：对已上传到 OSS 的图片，用同名图片的签名 URL（走 OSS 图片处理压缩）替换本地 asset 链接；
/// 其余素材仍按原逻辑内联，并统一过滤超过 20MB 的附件/图片。
pub(crate) fn inline_assets_with_urls(
    input: &str,
    data_dir: &Path,
    cache: &mut HashMap<String, String>,
    urls: &HashMap<String, String>,
) -> String {
    inline_assets_inner(input, data_dir, cache, Some(urls))
}

fn inline_assets_inner(
    input: &str,
    data_dir: &Path,
    cache: &mut HashMap<String, String>,
    urls: Option<&HashMap<String, String>>,
) -> String {
    const PREFIX: &str = "asset://localhost/";
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(idx) = rest.find(PREFIX) {
        out.push_str(&rest[..idx]);
        let after = &rest[idx + PREFIX.len()..];
        let end = after
            .find(|c| matches!(c, '"' | '\'' | '<' | '>' | '&' | ')' | '\n' | '\r' | '\t'))
            .unwrap_or(after.len());
        let raw_path = &after[..end];
        let replacement = if let Some(u) = urls.and_then(|m| m.get(raw_path)) {
            // OSS 图片：同名文件 + OSS 图片处理签名地址
            u.replace('&', "&amp;")
        } else if urls.is_some() {
            // OSS 通道：普通附件不内联进媒体包（手机端也用不到文件字节，保留原 asset 链接即可）；
            // 超过 20MB 或无法处理的图片用 1x1 透明占位，避免媒体对象膨胀。
            match resolve_asset_path(raw_path, data_dir) {
                Some(p) if mime_for_path(&p).starts_with("image/") => {
                    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==".to_string()
                }
                _ => format!("{PREFIX}{raw_path}"),
            }
        } else if let Some(v) = cache.get(raw_path) {
            v.clone()
        } else {
            let mut data_url = String::new();
            if let Some(p) = resolve_asset_path(raw_path, data_dir) {
                data_url = asset_data_url(&p);
            }
            cache.insert(raw_path.to_string(), data_url.clone());
            data_url
        };
        out.push_str(&replacement);
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

pub(crate) fn strip_img_html(input: &str) -> String {
    // 1) 删除 <figure class="...img-blk...">...</figure>
    let lower = input.to_ascii_lowercase();
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let lb = lower.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if i + 7 <= bytes.len() && &lb[i..i + 7] == b"<figure" {
            let tag_end = lower[i..].find('>').map(|p| i + p);
            if let Some(te) = tag_end {
                let tag = &lower[i..=te];
                if tag.contains("img-blk") {
                    if let Some(close_rel) = lower[te + 1..].find("</figure>") {
                        i = te + 1 + close_rel + "</figure>".len();
                        continue;
                    } else {
                        break;
                    }
                }
            }
        }
        // 复制到下一个 '<' 或整段
        let next = lower[i..].find('<').map(|p| i + p).unwrap_or(bytes.len());
        if next > i {
            out.push_str(&input[i..next]);
            i = next;
            continue;
        }
        out.push(input[i..].chars().next().unwrap_or(' '));
        i += input[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
    }

    // 2) 删除剩余 <img ...> 标签
    let lower2 = out.to_ascii_lowercase();
    let mut out2 = String::with_capacity(out.len());
    let mut j = 0usize;
    while j < out.len() {
        if let Some(rel) = lower2[j..].find("<img") {
            let pos = j + rel;
            out2.push_str(&out[j..pos]);
            if let Some(gt) = lower2[pos..].find('>') {
                j = pos + gt + 1;
            } else {
                j = out.len();
            }
        } else {
            out2.push_str(&out[j..]);
            break;
        }
    }
    out2
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("yunmao-sync-{}-{}-{}", tag, std::process::id(), nanos));
        std::fs::create_dir_all(&dir).expect("mkdir temp");
        dir
    }

    fn http_get(port: u16, target: &str) -> (u16, Vec<u8>) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect sync server");
        stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
            target, port
        );
        stream.write_all(req.as_bytes()).expect("write request");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        let split = raw.windows(4).position(|w| w == b"\r\n\r\n").expect("http header end");
        let head = String::from_utf8_lossy(&raw[..split]).to_string();
        let code = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(0);
        (code, raw[split + 4..].to_vec())
    }

    #[test]
    fn qr_sync_http_snapshot_flow() {
        let dir = temp_dir("qr");
        let db_path = dir.join("cloudcat.db");
        let asset_path = dir.join("assets").join("pic one.png");
        std::fs::create_dir_all(asset_path.parent().unwrap()).unwrap();
        let png_bytes: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4];
        std::fs::write(&asset_path, &png_bytes).unwrap();

        // 与桌面端 app.js assetUrl() 一致：asset://localhost/ + 对 '/' 分段编码（得到双斜杠路径）
        let encoded_path = asset_path
            .to_string_lossy()
            .split('/')
            .map(|seg| urlencoding::encode(seg).into_owned())
            .collect::<Vec<_>>()
            .join("/");
        let asset_url = format!("asset://localhost/{}", encoded_path);
        let expected_b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        let html = format!(
            "<h2>标题</h2><figure class=\"blk img-blk\" contenteditable=\"false\"><img src=\"{}\" alt=\"\"><figcaption>配图</figcaption></figure><p>保留这段文字</p>",
            asset_url
        );

        let conn = crate::db::open(&db_path).expect("open db");
        let state = serde_json::json!({
            "docs": [
                { "id": "d1", "title": "图文笔记", "updated": 2000 },
                { "id": "d2", "title": "旧格式内嵌", "content": "<figure class=\"blk img-blk\"><img src=\"data:image/png;base64,AAAA\"></figure><p>旧正文</p>", "updated": 1000 }
            ],
            "folders": [], "events": [], "memoData": { "memos": [] }, "settings": { "theme": "light" }
        });
        crate::db::save_state(&conn, &state.to_string()).unwrap();
        crate::db::save_kv(&conn, "doc:d1", &html).unwrap();
        let revs = serde_json::json!([{
            "id": "r1", "docId": "d1", "ts": 1500,
            "content": format!("<p>旧版文字</p><figure class=\"blk img-blk\"><img src=\"{}\"></figure>", asset_url)
        }]);
        crate::db::save_kv(&conn, "rev:d1", &revs.to_string()).unwrap();
        drop(conn);

        let srv = start(db_path.clone(), dir.clone()).expect("start sync server");
        assert_eq!(srv.port > 0, true);
        assert!(srv.url.contains(&format!(":{}/sync?token={}", srv.port, srv.token)));

        let (code, body) = http_get(srv.port, "/api/ping");
        assert_eq!(code, 200);
        let ping: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(ping["ok"], Value::Bool(true));

        let (code, body) = http_get(srv.port, "/");
        assert_eq!(code, 200);
        assert!(String::from_utf8_lossy(&body).contains("云猫笔记"));

        let (code, body) = http_get(srv.port, "/sync?token=wrong");
        assert_eq!(code, 403);
        assert!(String::from_utf8_lossy(&body).contains("同步码已失效"));

        let (code, _body) = http_get(srv.port, "/sync");
        assert_eq!(code, 403, "缺少 token 必须拒绝");

        // images=0：剥离全部图片，保留正文文字
        let (code, body) = http_get(srv.port, &format!("/api/snapshot?token={}&images=0", srv.token));
        assert_eq!(code, 200);
        let txt = String::from_utf8(body.clone()).unwrap();
        assert!(!txt.contains("img-blk"), "images=0 不应残留图片块");
        assert!(!txt.contains("<img"), "images=0 不应残留 img 标签");
        assert!(!txt.contains("asset://localhost/"), "images=0 不应残留本地资源地址");
        assert!(!txt.contains("data:image/"), "images=0 不应内联图片");
        let light: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(light["app"], "cloudcat-notes");
        assert_eq!(light["source"], "pc-qr");
        assert!(light["exportedAt"].as_str().map(|s| s.contains('T')).unwrap_or(false));
        assert!(light["data"]["__exportedAt"].is_string());
        let docs = light["data"]["docs"].as_array().unwrap();
        assert_eq!(docs.len(), 2);
        let d1 = docs.iter().find(|d| d["id"] == "d1").unwrap();
        assert_eq!(d1["content"], "<h2>标题</h2><p>保留这段文字</p>");
        let d2 = docs.iter().find(|d| d["id"] == "d2").unwrap();
        assert_eq!(d2["content"], "<p>旧正文</p>");
        let r1 = &light["data"]["revisions"][0];
        assert_eq!(r1["id"], "r1");
        assert_eq!(r1["content"], "<p>旧版文字</p>");

        // images=1：asset:// 内联为 data URL，正文与历史版本里的图片都同步
        let (code, body) = http_get(srv.port, &format!("/api/snapshot?token={}&images=1", srv.token));
        assert_eq!(code, 200);
        let full: Value = serde_json::from_slice(&body).unwrap();
        let full_txt = serde_json::to_string(&full).unwrap();
        assert!(!full_txt.contains("asset://localhost/"), "images=1 应把本地资源内联为 data URL");
        let expected_src = format!("data:image/png;base64,{}", expected_b64);
        let fd1 = full["data"]["docs"].as_array().unwrap().iter().find(|d| d["id"] == "d1").unwrap();
        let c1 = fd1["content"].as_str().unwrap();
        assert!(c1.contains(&expected_src), "正文图片应内联为 data URL");
        assert!(c1.contains("<figcaption>配图</figcaption>"), "图片说明文字保留");
        assert!(c1.contains("<p>保留这段文字</p>"));
        let fr1 = &full["data"]["revisions"][0];
        assert!(fr1["content"].as_str().unwrap().contains(&expected_src), "历史版本图片也应内联");
        let fd2 = full["data"]["docs"].as_array().unwrap().iter().find(|d| d["id"] == "d2").unwrap();
        assert!(fd2["content"].as_str().unwrap().contains("data:image/png;base64,AAAA"), "旧格式正文原样保留");

        // /sync 默认带图片；images=no 不代图
        let (code, body) = http_get(srv.port, &format!("/sync?token={}", srv.token));
        assert_eq!(code, 200);
        assert!(String::from_utf8_lossy(&body).contains(&expected_src));
        let (code, body) = http_get(srv.port, &format!("/api/data?token={}&images=no", srv.token));
        assert_eq!(code, 200);
        assert!(!String::from_utf8_lossy(&body).contains("data:image/"));

        let (code, _) = http_get(srv.port, "/nope");
        assert_eq!(code, 404);

        let port = srv.port;
        drop(srv);
        std::thread::sleep(Duration::from_millis(350));
        assert!(TcpStream::connect(("127.0.0.1", port)).is_err(), "停止后端口必须关闭");
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn http_post_json(port: u16, target: &str, body: &str) -> (u16, String, Vec<u8>) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect sync server");
        stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
        let req = format!(
            "POST {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nAccept-Encoding: identity\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            target, port, body.as_bytes().len(), body
        );
        stream.write_all(req.as_bytes()).expect("write request");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        let split = raw.windows(4).position(|w| w == b"\r\n\r\n").expect("http header end");
        let head = String::from_utf8_lossy(&raw[..split]).to_string();
        let code = head.lines().next().and_then(|l| l.split_whitespace().nth(1)).and_then(|s| s.parse::<u16>().ok()).unwrap_or(0);
        (code, head, raw[split + 4..].to_vec())
    }

    #[test]
    fn qr_sync_v2_plan_flow_respects_images_and_base() {
        let dir = temp_dir("qr-v2");
        let db_path = dir.join("cloudcat.db");
        let conn = crate::db::open(&db_path).expect("open db");
        let html = "<h2>图文</h2><figure class=\"blk img-blk\"><img src=\"data:image/png;base64,AAAA\"></figure><p>正文</p>";
        let state = serde_json::json!({
            "docs": [
                { "id": "d1", "title": "带图笔记", "updated": 2000 },
                { "id": "d2", "title": "纯文字", "updated": 1000 }
            ],
            "folders": [{ "id": "f1", "name": "默认" }], "events": [], "memoData": { "memos": [] },
            "settings": { "theme": "light", "revKeep": 20, "calendarOn": true }
        });
        crate::db::save_state(&conn, &state.to_string()).unwrap();
        crate::db::save_kv(&conn, "doc:d1", html).unwrap();
        crate::db::save_kv(&conn, "doc:d2", "<p>纯文字正文</p>").unwrap();
        drop(conn);

        let srv = start(db_path.clone(), dir.clone()).expect("start sync server");
        // ping advertises v2
        let (code, body) = http_get(srv.port, "/api/ping");
        assert_eq!(code, 200);
        let ping: Value = serde_json::from_slice(&body).unwrap();
        assert!(ping["syncVersions"].as_array().unwrap().iter().any(|v| v == 2));

        // token 错误必须是 403
        let (code, head, _) = http_post_json(srv.port, "/api/v2/plan?token=wrong", r#"{"protocol":2,"bootstrap":true,"images":false}"#);
        assert_eq!(code, 403);
        assert!(head.to_ascii_lowercase().contains("access-control-allow-origin: *"), "POST 错误分支也要带 CORS 头");

        // images=false：doc_content 给骨架，doc_media 标 skipped 且不下发 HTML
        let (code, head, body) = http_post_json(srv.port, &format!("/api/v2/plan?token={}", srv.token), r#"{"protocol":2,"base":{},"local":{},"bootstrap":true,"images":false}"#);
        assert_eq!(code, 200);
        assert!(head.to_ascii_lowercase().contains("access-control-allow-origin: *"));
        let plan: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(plan["protocol"], 2);
        assert!(plan["manifest"]["doc_meta:d1"].is_string());
        assert!(plan["manifest"]["doc_media:d1"].is_string());
        let changes = plan["changes"].as_array().unwrap();
        let c1 = changes.iter().find(|c| c["type"] == "doc_content" && c["id"] == "d1").expect("doc_content d1");
        assert_eq!(c1["data"]["html"], "<h2>图文</h2><p>正文</p>");
        assert_eq!(c1["data"]["full"], false);
        let m1 = changes.iter().find(|c| c["type"] == "doc_media" && c["id"] == "d1").expect("doc_media d1");
        assert_eq!(m1["data"]["skipped"], true);
        assert_eq!(m1["data"]["empty"], false);
        assert!(m1["data"].get("html").is_none(), "images=false 不应下发完整 HTML");
        let m2 = changes.iter().find(|c| c["type"] == "doc_media" && c["id"] == "d2").expect("doc_media d2");
        assert_eq!(m2["data"]["empty"], true);
        let bytes = serde_json::to_vec(&plan).unwrap();
        assert!(bytes.len() > 100);

        // images=true：同一 base 下只下发带图文档的完整 HTML 媒体（且非 d2 的 doc_content）
        let html2 = "<p>纯文字</p>";
        crate::db::save_kv(&crate::db::open(&db_path).unwrap(), "doc:d2", html2).unwrap();
        let (code, _head, body) = http_post_json(srv.port, &format!("/api/v2/plan?token={}", srv.token), r#"{"protocol":2,"base":{},"local":{},"bootstrap":true,"images":true}"#);
        assert_eq!(code, 200);
        let plan2: Value = serde_json::from_slice(&body).unwrap();
        let changes2 = plan2["changes"].as_array().unwrap();
        let c1b = changes2.iter().find(|c| c["type"] == "doc_content" && c["id"] == "d1").expect("doc_content d1 images=true");
        let chtml = c1b["data"]["html"].as_str().unwrap_or("");
        assert_eq!(c1b["data"]["full"], true);
        assert!(chtml.contains("data:image/png;base64,AAAA"), "images=true 完整 HTML 应内联图片: {chtml}");
        assert!(!chtml.contains("asset://"));
        let m1b = changes2.iter().find(|c| c["type"] == "doc_media" && c["id"] == "d1").expect("doc_media d1 images=true");
        assert_eq!(m1b["data"]["inline"], true, "完整 HTML 已随 doc_content 下发时 doc_media 标 inline");
        // 二次请求：以完整 manifest 为 base，应无新增/变更（只校验文档相关 key）
        let base_json = serde_json::to_string(&plan2["manifest"]).unwrap();
        let req = format!(r#"{{"protocol":2,"base":{},"bootstrap":false,"images":true}}"#, base_json);
        let (code, _h, body) = http_post_json(srv.port, &format!("/api/v2/plan?token={}", srv.token), &req);
        assert_eq!(code, 200);
        let plan3: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(plan3["changes"].as_array().unwrap().len(), 0, "无变化时不应重复下发: {}", plan3["changes"]);
        assert_eq!(plan3["deleted"].as_array().unwrap().len(), 0);

        drop(srv);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn qr_sync_post_body_in_second_packet_after_headers() {
        // 回归：macOS 上 accept() 的 socket 继承 O_NONBLOCK；手机 HttpURLConnection
        // 往往先发请求头再发 body，服务端不能读完头后立刻 EAGAIN (os error 35)。
        let dir = temp_dir("qr-split-body");
        let db_path = dir.join("cloudcat.db");
        let conn = crate::db::open(&db_path).expect("open db");
        let state = serde_json::json!({
            "docs": [{ "id": "d1", "title": "t", "updated": 1 }],
            "folders": [], "events": [], "memoData": { "memos": [] }, "settings": { "theme": "light" }
        });
        crate::db::save_state(&conn, &state.to_string()).unwrap();
        crate::db::save_kv(&conn, "doc:d1", "<p>x</p>").unwrap();
        drop(conn);
        let srv = start(db_path, dir.clone()).expect("start sync server");
        let body = r#"{"protocol":2,"base":{},"local":{},"bootstrap":true,"images":false}"#;
        let mut stream = TcpStream::connect(("127.0.0.1", srv.port)).expect("connect");
        stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
        let head = format!(
            "POST /api/v2/plan?token={} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nAccept-Encoding: identity\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            srv.token, srv.port, body.as_bytes().len()
        );
        stream.write_all(head.as_bytes()).expect("write headers");
        // 模拟 Android HttpURLConnection：头包与 body 包之间有间隔
        std::thread::sleep(Duration::from_millis(250));
        stream.write_all(body.as_bytes()).expect("write body");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        let split = raw.windows(4).position(|w| w == b"\r\n\r\n").expect("response header end");
        let status = String::from_utf8_lossy(&raw[..split]).lines().next().unwrap_or("").to_string();
        assert!(status.contains("200"), "split POST should succeed, got: {status} body={}", String::from_utf8_lossy(&raw[split+4..]));
        let plan: Value = serde_json::from_slice(&raw[split + 4..]).expect("plan json");
        assert_eq!(plan["protocol"], 2);
        drop(srv);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn strip_img_html_keeps_text_around_figures() {
        let src = "<p>前文</p><figure class=\"blk img-blk\"><img src=\"data:image/png;base64,AA\"><figcaption>说明</figcaption></figure><p>后文</p>";
        assert_eq!(strip_img_html(src), "<p>前文</p><p>后文</p>");
        assert_eq!(strip_img_html("<p>a<img src=\"x\">b</p>"), "<p>ab</p>");
        assert_eq!(strip_img_html("纯文本"), "纯文本");
    }

    fn http_get_headers(port: u16, target: &str, extra_headers: &str) -> (u16, String, Vec<u8>) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect sync server");
        stream.set_read_timeout(Some(Duration::from_secs(15))).ok();
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{}Connection: close\r\n\r\n",
            target, port, extra_headers
        );
        stream.write_all(req.as_bytes()).expect("write request");
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).expect("read response");
        let split = raw.windows(4).position(|w| w == b"\r\n\r\n").expect("http header end");
        let head = String::from_utf8_lossy(&raw[..split]).to_string();
        let code = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(0);
        (code, head, raw[split + 4..].to_vec())
    }

    #[test]
    fn qr_sync_gzip_compresses_large_snapshot_and_slow_client_does_not_block() {
        let dir = temp_dir("gzip");
        let db_path = dir.join("cloudcat.db");
        let big_html = format!("<p>{}</p>", "云猫笔记同步压缩测试".repeat(3000));
        let conn = crate::db::open(&db_path).expect("open db");
        let state = serde_json::json!({
            "docs": [{ "id": "d_big", "title": "大文档", "updated": 2000 }],
            "folders": [], "events": [], "memoData": { "memos": [] }, "settings": { "theme": "light" }
        });
        crate::db::save_state(&conn, &state.to_string()).unwrap();
        crate::db::save_kv(&conn, "doc:d_big", &big_html).unwrap();
        drop(conn);

        let srv = start(db_path, dir.clone()).expect("start sync server");

        // 模拟只发了半截请求头的慢客户端：不能阻塞其他请求
        let mut slow = TcpStream::connect(("127.0.0.1", srv.port)).unwrap();
        let partial = format!(
            "GET /api/snapshot?token={}&images=0 HTTP/1.1\r\nHost: 127.0.0.1\r\n",
            srv.token
        );
        slow.write_all(partial.as_bytes()).unwrap();
        let t0 = std::time::Instant::now();
        let (code, _, ping_body) = http_get_headers(srv.port, "/api/ping", "");
        assert_eq!(code, 200);
        assert!(String::from_utf8_lossy(&ping_body).contains("yunmao-qr-sync"));
        assert!(t0.elapsed() < Duration::from_secs(3), "慢连接阻塞了其他请求：{:?}", t0.elapsed());
        drop(slow);

        let target = format!("/api/snapshot?token={}&images=0", srv.token);
        // 支持 gzip 的客户端：返回压缩后的 JSON
        let (code, head, body) = http_get_headers(srv.port, &target, "Accept-Encoding: gzip, deflate\r\n");
        assert_eq!(code, 200);
        assert!(head.to_ascii_lowercase().contains("content-encoding: gzip"), "应返回 gzip：{}", head);
        assert!(head.to_ascii_lowercase().contains("vary: accept-encoding"));
        let raw_len: usize = head
            .lines()
            .find_map(|l| {
                let (k, v) = l.split_once(':')?;
                if k.eq_ignore_ascii_case("content-length") { Some(v.trim().parse().ok()?) } else { None }
            })
            .expect("content-length");
        assert!(raw_len < 100_000, "大文档应明显压缩，实际 {} 字节", raw_len);
        let mut decoded = String::new();
        flate2::read::GzDecoder::new(&body[..]).read_to_string(&mut decoded).expect("gunzip");
        let snap: Value = serde_json::from_str(&decoded).expect("json snapshot");
        assert_eq!(snap["data"]["docs"][0]["content"].as_str().unwrap(), big_html);
        assert!(decoded.len() > raw_len * 5, "gzip 应有明显压缩比：{} -> {}", decoded.len(), raw_len);

        // 不支持 gzip 的客户端：仍返回未压缩 JSON
        let (code, head, body) = http_get_headers(srv.port, &target, "");
        assert_eq!(code, 200);
        assert!(!head.to_ascii_lowercase().contains("content-encoding:"));
        let plain: Value = serde_json::from_slice(&body).expect("plain json snapshot");
        assert_eq!(plain["data"]["docs"][0]["content"].as_str().unwrap(), big_html);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn inline_assets_keeps_spaces_in_paths() {
        let dir = std::env::temp_dir().join(format!("cloudcat inline assets {}", std::process::id()));
        let assets = dir.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        let img = assets.join("pic.png");
        std::fs::write(&img, [137u8, 80, 78, 71, 13, 10, 26, 10]).unwrap();
        let html = format!(
            "<p>x</p><figure class=\"img-blk\"><img src='asset://localhost/{}'></figure>",
            img.to_string_lossy()
        );
        let mut cache = HashMap::new();
        let out = inline_assets(&html, &dir, &mut cache);
        assert!(!out.contains("asset://localhost/"), "本地资源路径不应残留：{out}");
        assert!(out.contains("data:image/png;base64,"), "含空格路径应成功内联：{out}");
        assert!(!out.contains(" Support/"), "路径不能按空格截断");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
