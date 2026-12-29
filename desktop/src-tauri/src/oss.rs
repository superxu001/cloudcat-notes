//! 阿里云 OSS：数据库备份 + 增量同步对象（V1 签名，HMAC-SHA1）。
//! 不依赖第三方 SDK，只用 reqwest + hmac + sha1，便于跨平台编译。

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use flate2::read::GzDecoder;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::Sha1;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

type HmacSha1 = Hmac<Sha1>;

fn default_true() -> bool { true }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OssConfig {
    #[serde(default)]
    pub endpoint: String,
    #[serde(default)]
    pub bucket: String,
    #[serde(default, rename = "accessKeyId")]
    pub access_key_id: String,
    #[serde(default, rename = "accessKeySecret")]
    pub access_key_secret: String,
    #[serde(default)]
    pub prefix: String,
    /// 自动备份间隔（分钟），0 表示关闭
    #[serde(default)]
    pub auto_interval_min: u32,
    /// 云端保留份数
    #[serde(default)]
    pub keep: u32,
    /// 手机同步通道：lan（局域网扫码）或 oss（OSS 云同步）
    #[serde(default = "default_sync_mode", rename = "syncMode")]
    pub sync_mode: String,
    /// OSS 同步对象前缀；为空时使用 prefix + "sync/v1/"
    #[serde(default, rename = "syncPrefix")]
    pub sync_prefix: String,
    /// 本地保存后是否自动增量上传到 OSS
    #[serde(default = "default_true", rename = "syncAuto")]
    pub sync_auto: bool,
}

fn default_sync_mode() -> String { "lan".to_string() }

impl Default for OssConfig {
    fn default() -> Self {
        Self {
            endpoint: String::new(),
            bucket: String::new(),
            access_key_id: String::new(),
            access_key_secret: String::new(),
            prefix: "cloudcat/".into(),
            auto_interval_min: 30,
            keep: 30,
            sync_mode: "lan".into(),
            sync_prefix: String::new(),
            sync_auto: true,
        }
    }
}

impl OssConfig {
    pub fn is_ready(&self) -> bool {
        !self.endpoint.is_empty()
            && !self.bucket.is_empty()
            && !self.access_key_id.is_empty()
            && !self.access_key_secret.is_empty()
    }

    pub fn normalized_prefix(&self) -> String {
        let raw = self.prefix.trim();
        if raw.is_empty() {
            "cloudcat/".to_string()
        } else if raw.ends_with('/') {
            raw.to_string()
        } else {
            format!("{}/", raw)
        }
    }

    /// 同步对象前缀（始终以 / 结尾，不带开头的 /）
    pub fn sync_prefix(&self) -> String {
        let raw = self.sync_prefix.trim().trim_start_matches('/');
        let p = if !raw.is_empty() {
            raw.to_string()
        } else {
            format!("{}sync/v1/", self.normalized_prefix())
        };
        if p.ends_with('/') { p } else { format!("{}/", p) }
    }
}

fn sign(secret: &str, to_sign: &str) -> String {
    let mut mac = HmacSha1::new_from_slice(secret.as_bytes()).expect("hmac key");
    mac.update(to_sign.as_bytes());
    B64.encode(mac.finalize().into_bytes())
}

fn object_url(cfg: &OssConfig, key: &str) -> String {
    let raw = cfg.endpoint.trim().trim_end_matches('/');
    // 支持两种填写：oss-cn-beijing.aliyuncs.com 或 https://oss-cn-beijing.aliyuncs.com
    // 真实 OSS 统一走 virtual-host（bucket.endpoint）；仅本机/代理（http:// 或 localhost/IP）走 path-style。
    let (scheme, hostport) = if let Some(h) = raw.strip_prefix("https://") {
        ("https", h)
    } else if let Some(h) = raw.strip_prefix("http://") {
        ("http", h)
    } else {
        ("https", raw)
    };
    let host_only = hostport.split(':').next().unwrap_or(hostport);
    let local_proxy = scheme == "http"
        || host_only == "localhost"
        || host_only == "127.0.0.1"
        || host_only == "::1"
        || host_only.starts_with("10.")
        || host_only.starts_with("192.168.")
        || host_only.starts_with("172.");
    if local_proxy {
        format!("{}://{}/{}/{}", scheme, hostport, cfg.bucket, key.trim_start_matches('/'))
    } else {
        format!("{}://{}.{}/{}", scheme, cfg.bucket, hostport, key.trim_start_matches('/'))
    }
}

/// 对象存储请求基础方法；返回 (HTTP 状态码, body)。
/// 支持 GET / PUT / HEAD / DELETE；PUT 时附带 Content-Type，GET 时不发送 Content-Type（签名一致）。
pub async fn request_object(
    cfg: &OssConfig,
    method: &str,
    key: &str,
    body: Option<Vec<u8>>,
    content_type: &str,
    timeout_secs: u64,
) -> Result<(u16, Vec<u8>), String> {
    if !cfg.is_ready() {
        return Err("OSS 配置不完整（endpoint/bucket/AK/SK）".into());
    }
    let date = chrono::Utc::now()
        .format("%a, %d %b %Y %H:%M:%S GMT")
        .to_string();
    let resource = format!("/{}/{}", cfg.bucket, key.trim_start_matches('/'));
    let ct = if method == "PUT" { content_type } else { "" };
    // OSS V1 签名：VERB\nContent-MD5\nContent-Type\nDate\nCanonicalizedHeaders\nCanonicalizedResource
    let to_sign = format!("{method}\n\n{ct}\n{date}\n{resource}");
    let signature = sign(&cfg.access_key_secret, &to_sign);
    let url = object_url(cfg, key);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs.max(10)))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let mut req = match method {
        "PUT" => client.put(&url).body(body.unwrap_or_default()),
        "GET" => client.get(&url),
        "HEAD" => client.head(&url),
        "DELETE" => client.delete(&url),
        other => return Err(format!("不支持的 OSS 请求方法: {other}")),
    };
    req = req
        .header("Date", date)
        .header("Authorization", format!("OSS {}:{}", cfg.access_key_id, signature))
        .header("Connection", "close");
    if method == "PUT" {
        req = req.header("Content-Type", content_type);
    }
    let resp = req.send().await.map_err(|e| format!("OSS 请求失败: {e}"))?;
    let status = resp.status().as_u16();
    let bytes = resp.bytes().await.map(|b| b.to_vec()).unwrap_or_default();
    Ok((status, bytes))
}

/// 上传字节到 OSS（数据库整库备份沿用）
pub async fn put_object(cfg: &OssConfig, key: &str, body: Vec<u8>) -> Result<(), String> {
    let (status, resp) = request_object(cfg, "PUT", key, Some(body), "application/octet-stream", 120).await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(format!("OSS 返回 {status}: {}", String::from_utf8_lossy(&resp).chars().take(300).collect::<String>()))
    }
}

/// 上传 gzip 压缩的 JSON 对象；统一 Content-Type=application/gzip，移动端原生层按 gzip 解压后解析。
pub async fn put_gzip_object(cfg: &OssConfig, key: &str, body: Vec<u8>) -> Result<(), String> {
    let (status, resp) = request_object(cfg, "PUT", key, Some(body), "application/gzip", 120).await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(format!("OSS 上传 {} 返回 {status}: {}", key, String::from_utf8_lossy(&resp).chars().take(300).collect::<String>()))
    }
}

/// 移动端图片同步使用的 OSS 图片处理参数：等比缩到宽 1200 以内，转 WebP 并压到约原图 10%~20% 体积。
fn image_process_for_key(key: &str) -> Option<&'static str> {
    let ext = key.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        // GIF 保留原图动画；SVG/ICO 不交给位图处理
        "gif" | "svg" | "ico" => None,
        _ => Some("image/resize,w_1200/quality,q_60/format,webp"),
    }
}

fn encoded_oss_key(key: &str) -> String {
    key.split('/')
        .map(|seg| urlencoding::encode(seg).into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// 生成长期有效的同名图片预签名 URL（V1 签名，支持 x-oss-process 图片处理）。
fn presigned_image_url(cfg: &OssConfig, full_key: &str, process: Option<&str>) -> String {
    const EXPIRES: i64 = 4102444800; // 2100-01-01，固定值保证媒体 HTML 稳定可比较
    let resource = match process {
        Some(p) => format!("/{}/{}?x-oss-process={}", cfg.bucket, full_key, p),
        None => format!("/{}/{}", cfg.bucket, full_key),
    };
    let sig = sign(&cfg.access_key_secret, &format!("GET\n\n\n{}\n{}", EXPIRES, resource));
    let base = object_url(cfg, "");
    let mut query = String::new();
    if let Some(p) = process {
        query.push_str("x-oss-process=");
        query.push_str(p);
        query.push('&');
    }
    format!(
        "{}{}?{}OSSAccessKeyId={}&Expires={}&Signature={}",
        base,
        encoded_oss_key(full_key),
        query,
        urlencoding::encode(&cfg.access_key_id),
        EXPIRES,
        urlencoding::encode(&sig)
    )
}

/// 上传原始图片字节（不做 gzip；Content-Type 与 Cache-Control 便于 WebView 长缓存）。
async fn put_image_object(cfg: &OssConfig, key: &str, body: Vec<u8>, content_type: &str) -> Result<(), String> {
    let date = chrono::Utc::now()
        .format("%a, %d %b %Y %H:%M:%S GMT")
        .to_string();
    let resource = format!("/{}/{}", cfg.bucket, key);
    let to_sign = format!("PUT\n\n{}\n{}\n{}", content_type, date, resource);
    let signature = sign(&cfg.access_key_secret, &to_sign);
    let base = object_url(cfg, "");
    let url = format!("{}{}", base, encoded_oss_key(key));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let resp = client
        .put(&url)
        .body(body)
        .header("Date", date)
        .header("Content-Type", content_type)
        .header("Cache-Control", "public, max-age=31536000, immutable")
        .header("Authorization", format!("OSS {}:{}", cfg.access_key_id, signature))
        .header("Connection", "close")
        .send()
        .await
        .map_err(|e| format!("上传图片到 OSS 失败: {e}"))?;
    let status = resp.status().as_u16();
    if (200..300).contains(&status) {
        Ok(())
    } else {
        let body = resp.text().await.unwrap_or_default();
        Err(format!("OSS 上传图片 {} 返回 {status}: {}", key, body.chars().take(300).collect::<String>()))
    }
}

fn is_image_asset_path(path: &Path) -> bool {
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "avif" | "ico" | "svg")
}

/// 扫描当前快照引用的本地图片：按原文件名上传到 OSS 的 media-images/ 目录，并返回
/// “文档里的 asset:// 原始 src → 带 OSS 图片压缩参数的签名 URL”映射。
/// 已经上传过的同名对象不重复上传；超过 20MB 的图片由内联阶段过滤。
pub(crate) async fn prepare_oss_images(
    cfg: &OssConfig,
    snap: &crate::sync_v2::Snapshot,
    data_dir: &Path,
    uploaded: &BTreeSet<String>,
) -> Result<(HashMap<String, String>, Vec<String>, u64), String> {
    let prefix = cfg.sync_prefix();
    let mut src_to_key: Vec<(String, String)> = Vec::new();
    let mut wanted: HashMap<String, PathBuf> = HashMap::new();
    let mut seen_src: BTreeSet<String> = BTreeSet::new();

    for srcs in snap.media_srcs_by_doc.values() {
        for src in srcs {
            let raw_path = match src.strip_prefix("asset://localhost/") {
                Some(p) => p.to_string(),
                None => continue,
            };
            let Some(path) = crate::sync_server::resolve_asset_path(&raw_path, data_dir) else { continue; };
            if !is_image_asset_path(&path) { continue; }
            match std::fs::metadata(&path) {
                Ok(meta) if meta.len() <= crate::sync_server::MAX_SYNC_ASSET_BYTES => {}
                _ => continue,
            }
            let fname = match path.file_name().and_then(|s| s.to_str()) {
                Some(n) if !n.is_empty() => n.replace(['/', '\\', '\0'], "_"),
                _ => continue,
            };
            let key = format!("media-images/{}", fname);
            if seen_src.insert(raw_path.clone()) {
                src_to_key.push((raw_path.clone(), key.clone()));
            }
            wanted.entry(key).or_insert(path);
        }
    }

    let todo: Vec<(String, PathBuf)> = wanted
        .iter()
        .filter(|(k, _)| !uploaded.contains(*k))
        .map(|(k, p)| (k.clone(), p.clone()))
        .collect();

    let mut new_keys: Vec<String> = Vec::new();
    let mut new_image_bytes: u64 = 0;
    if !todo.is_empty() {
        use futures::stream::{self, StreamExt};
        let results: Vec<Result<(String, u64), String>> = stream::iter(todo.into_iter().map(|(key, path)| async move {
            let bytes = std::fs::read(&path).map_err(|e| format!("读取本地图片 {} 失败: {e}", path.display()))?;
            let len = bytes.len() as u64;
            let content_type = crate::sync_server::mime_for_path(&path);
            let full_key = format!("{}{}", cfg.sync_prefix(), key);
            put_image_object(cfg, &full_key, bytes, content_type).await?;
            Ok((key, len))
        }))
        .buffer_unordered(6)
        .collect()
        .await;
        for r in results {
            let (key, len) = r?;
            new_keys.push(key);
            new_image_bytes += len;
        }
        new_keys.sort();
        new_keys.dedup();
    }

    let mut urls: HashMap<String, String> = HashMap::new();
    for (src, key) in src_to_key {
        let full_key = format!("{}{}", prefix, key);
        let process = image_process_for_key(&key);
        urls.insert(src, presigned_image_url(cfg, &full_key, process));
    }
    let _ = prefix;
    Ok((urls, new_keys, new_image_bytes))
}

pub async fn get_object(cfg: &OssConfig, key: &str) -> Result<Option<Vec<u8>>, String> {
    let (status, body) = request_object(cfg, "GET", key, None, "", 60).await?;
    if status == 200 { Ok(Some(body)) }
    else if status == 404 { Ok(None) }
    else { Err(format!("OSS 读取 {} 返回 {status}: {}", key, String::from_utf8_lossy(&body).chars().take(300).collect::<String>())) }
}

fn gunzip_json(bytes: &[u8]) -> Result<Value, String> {
    let mut decoder = GzDecoder::new(bytes);
    let mut s = String::new();
    decoder.read_to_string(&mut s).map_err(|e| format!("解压 OSS 对象失败: {e}"))?;
    serde_json::from_str(&s).map_err(|e| format!("解析 OSS JSON 失败: {e}"))
}

/// 生成备份对象键：prefix/db/cloudcat-20261209-2304.db
pub fn backup_key(cfg: &OssConfig) -> String {
    let prefix = cfg.normalized_prefix();
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    format!("{prefix}db/cloudcat-{stamp}.db")
}

/* ---------------- OSS 增量同步状态与上传 ---------------- */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncPackRef {
    pub seq: u64,
    pub key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct OssSyncState {
    #[serde(default)]
    pub protocol: u32,
    #[serde(default, rename = "writerEpoch")]
    pub writer_epoch: String,
    #[serde(default)]
    pub seq: u64,
    #[serde(default)]
    pub manifest: BTreeMap<String, String>,
    #[serde(default, rename = "snapshotSeq")]
    pub snapshot_seq: u64,
    #[serde(default, rename = "snapshotKey")]
    pub snapshot_key: String,
    #[serde(default, rename = "mediaKeys")]
    pub media_keys: Vec<String>,
    #[serde(default, rename = "mediaVersion")]
    pub media_version: u32,
    /// 已上传到 OSS 的同名图片对象键（相对 sync 前缀），避免重复上传
    #[serde(default, rename = "imageKeys")]
    pub image_keys: Vec<String>,
    #[serde(default)]
    pub packs: Vec<SyncPackRef>,
    #[serde(default, rename = "lastUploadAt")]
    pub last_upload_at: i64,
    #[serde(default, rename = "lastError")]
    pub last_error: String,
    /// 联系人强制重发版本：升级后首次上传把全部联系人放进增量包，让手机端用电脑端名单覆盖本地旧/示例联系人
    #[serde(default, rename = "contactsResyncVersion")]
    pub contacts_resync_version: u32,
}

const CONTACTS_RESYNC_VERSION: u32 = 1;

pub fn state_path(data_dir: &Path) -> PathBuf {
    data_dir.join("oss-sync-state.json")
}

fn load_sync_state(data_dir: &Path) -> OssSyncState {
    std::fs::read_to_string(state_path(data_dir))
        .ok()
        .and_then(|s| serde_json::from_str::<OssSyncState>(&s).ok())
        .unwrap_or_default()
}

fn save_sync_state(data_dir: &Path, st: &OssSyncState) -> Result<(), String> {
    let s = serde_json::to_string_pretty(st).map_err(|e| e.to_string())?;
    let tmp = state_path(data_dir).with_extension("json.tmp");
    std::fs::write(&tmp, s).map_err(|e| format!("写入本地同步状态失败: {e}"))?;
    std::fs::rename(&tmp, state_path(data_dir)).map_err(|e| format!("更新本地同步状态失败: {e}"))
}

fn new_epoch() -> String {
    let ms = chrono::Utc::now().timestamp_millis();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    format!("{:x}-{:x}-{:x}", ms, nanos, std::process::id())
}

/// 统计一次 OSS 上传实际写入的文件数与字节数，供同步日志展示。
#[derive(Default, Clone)]
struct UploadTally {
    files: u64,
    bytes: u64,
    breakdown: Vec<(String, u64, u64)>,
}

impl UploadTally {
    fn add(&mut self, label: &str, files: u64, bytes: u64) {
        if files == 0 {
            return;
        }
        self.files += files;
        self.bytes += bytes;
        if let Some(item) = self.breakdown.iter_mut().find(|(l, _, _)| l == label) {
            item.1 += files;
            item.2 += bytes;
        } else {
            self.breakdown.push((label.to_string(), files, bytes));
        }
    }

    fn breakdown_json(&self) -> Vec<Value> {
        self.breakdown
            .iter()
            .map(|(label, files, bytes)| json!({"label": label, "files": files, "bytes": bytes}))
            .collect()
    }
}

/// 把当前数据库快照增量上传到 OSS。
/// 返回 JSON 状态给前端展示；失败时把错误写入状态文件并返回 Err。
pub async fn upload_sync(
    cfg: &OssConfig,
    snap: &crate::sync_v2::Snapshot,
    data_dir: &Path,
) -> Result<Value, String> {
    if !cfg.is_ready() {
        return Err("尚未配置 OSS（endpoint / bucket / AccessKey）".into());
    }
    let prefix = cfg.sync_prefix();
    let current_key = format!("{}current.json", prefix);
    let mut st = load_sync_state(data_dir);
    let mut reset_reason = String::new();

    // 校验远端指针是否仍是本机上次上传的版本；否则重新开始一个新 epoch 并上传全量快照
    let remote_cur = match get_object(cfg, &current_key).await {
        Ok(Some(bytes)) => gunzip_json(&bytes).ok(),
        Ok(None) => None,
        Err(e) => {
            st.last_error = e.clone();
            let _ = save_sync_state(data_dir, &st);
            return Err(e);
        }
    };
    let mut reset = false;
    if st.seq == 0 || st.writer_epoch.is_empty() {
        reset = true;
        reset_reason = "首次上传".to_string();
    } else {
        match remote_cur.as_ref() {
            Some(v) => {
                let r_epoch = v.get("writerEpoch").and_then(|x| x.as_str()).unwrap_or("");
                let r_seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
                if r_epoch != st.writer_epoch || r_seq != st.seq {
                    reset = true;
                    reset_reason = "云端指针已变化，重新对齐".to_string();
                }
            }
            None => {
                reset = true;
                reset_reason = "云端指针缺失，重新上传".to_string();
            }
        }
    }
    if reset {
        st.writer_epoch = new_epoch();
        st.seq = 0;
        st.manifest = BTreeMap::new();
        st.snapshot_seq = 0;
        st.snapshot_key = String::new();
        st.packs = Vec::new();
        st.media_keys = Vec::new();
        // 更换存储位置/重开写端后必须重新确认同名图片对象
        st.image_keys = Vec::new();
    }

    // 媒体对象版本 3：图片改为 OSS 同名文件 + 图片处理压缩（不再整包 base64 内联），历史媒体 HTML 全量重建一次
    let refresh_all_media = st.media_version < 3;
    let uploaded_images: BTreeSet<String> = st.image_keys.iter().cloned().collect();
    let (image_urls, new_image_keys, new_image_bytes) = prepare_oss_images(cfg, snap, data_dir, &uploaded_images).await?;
    let mut tally = UploadTally::default();
    tally.add("图片", new_image_keys.len() as u64, new_image_bytes);
    let force_contacts = st.contacts_resync_version < CONTACTS_RESYNC_VERSION;
    let pack = crate::sync_v2::build_pack_against_manifest_with_images_force(
        snap,
        data_dir,
        &st.manifest,
        refresh_all_media,
        &image_urls,
        force_contacts,
    );
    let current_manifest = pack.new_manifest.clone();

    // 无变化且远端指针正常：不上传新包
    if st.seq > 0 && pack.changes.is_empty() && pack.deleted.is_empty() && pack.media_objects.is_empty() {
        st.last_error.clear();
        st.last_upload_at = chrono::Utc::now().timestamp_millis();
        if force_contacts { st.contacts_resync_version = CONTACTS_RESYNC_VERSION; }
        if refresh_all_media { st.media_version = 3; }
        if !new_image_keys.is_empty() {
            let mut keys: BTreeSet<String> = st.image_keys.iter().cloned().collect();
            keys.extend(new_image_keys.iter().cloned());
            st.image_keys = keys.into_iter().collect();
        }
        let _ = save_sync_state(data_dir, &st);
        return Ok(json!({
            "ok": true,
            "uploaded": false,
            "unchanged": true,
            "seq": st.seq,
            "writerEpoch": st.writer_epoch,
            "entities": current_manifest.len(),
            "uploadedFiles": tally.files,
            "uploadedBytes": tally.bytes,
            "uploadBreakdown": tally.breakdown_json(),
            "lastUploadAt": st.last_upload_at
        }));
    }

    let new_seq = st.seq + 1;
    let mut media_set: BTreeSet<String> = st.media_keys.iter().cloned().collect();

    // 1. 先上传增量媒体对象（图片完整 HTML，gzip JSON）
    for (key, bytes) in &pack.media_objects {
        let full_key = format!("{}{}", prefix, key);
        let len = bytes.len() as u64;
        put_gzip_object(cfg, &full_key, bytes.clone()).await?;
        tally.add("媒体对象", 1, len);
        media_set.insert(key.clone());
    }

    // 2. 上传增量包
    let created_at = chrono::Utc::now().timestamp_millis();
    let pack_body = json!({
        "protocol": 2,
        "seq": new_seq,
        "parentSeq": st.seq,
        "writerEpoch": st.writer_epoch,
        "createdAt": created_at,
        "changes": pack.changes,
        "deleted": pack.deleted
    });
    let pack_gz = crate::sync_v2::gzip_json(&pack_body)?;
    let pack_hash = crate::sync_v2::sha256_hex(&pack_gz);
    let pack_key = format!("packs/{:06}-{}.json.gz", new_seq, &pack_hash[..12]);
    let pack_len = pack_gz.len() as u64;
    put_gzip_object(cfg, &format!("{}{}", prefix, pack_key), pack_gz).await?;
    tally.add("增量包", 1, pack_len);

    // 3. 按需上传全量快照（首次/重置，或每 30 个包）
    let need_snapshot = reset || st.snapshot_seq == 0 || new_seq.saturating_sub(st.snapshot_seq) >= 30;
    let mut snapshot_seq = st.snapshot_seq;
    let mut snapshot_key = st.snapshot_key.clone();
    if need_snapshot {
        let (snap_changes, snap_media_objects, snap_media_keys) =
            crate::sync_v2::build_full_snapshot_changes_with_images(snap, data_dir, &image_urls);
        for (key, bytes) in snap_media_objects {
            if !media_set.contains(&key) {
                let len = bytes.len() as u64;
                put_gzip_object(cfg, &format!("{}{}", prefix, key), bytes).await?;
                tally.add("媒体对象", 1, len);
                media_set.insert(key.clone());
            }
        }
        for k in snap_media_keys {
            media_set.insert(k);
        }
        let snap_body = json!({
            "protocol": 2,
            "seq": new_seq,
            "writerEpoch": st.writer_epoch,
            "createdAt": created_at,
            "changes": snap_changes
        });
        let snap_gz = crate::sync_v2::gzip_json(&snap_body)?;
        snapshot_key = format!("snapshots/{:06}-{}.json.gz", new_seq, &crate::sync_v2::sha256_hex(&snap_gz)[..12]);
        let snap_len = snap_gz.len() as u64;
        put_gzip_object(cfg, &format!("{}{}", prefix, snapshot_key), snap_gz).await?;
        tally.add("全量快照", 1, snap_len);
        snapshot_seq = new_seq;
    }

    // 3.5 上传知识库归属元信息（轻量 JSON，供旧手机端一次性修复知识库与文档/文件夹归属，不拉完整快照）
    {
        let mut kb_changes: Vec<Value> = Vec::new();
        for (_, e) in snap.entities.iter() {
            if matches!(e.etype.as_str(), "kb" | "folder" | "doc_meta" | "kb_layout") {
                kb_changes.push(json!({
                    "type": e.etype,
                    "id": e.id,
                    "data": e.value,
                    "hash": e.hash
                }));
            }
        }
        let kb_body = json!({
            "protocol": 2,
            "seq": new_seq,
            "writerEpoch": st.writer_epoch,
            "createdAt": created_at,
            "changes": kb_changes
        });
        let kb_gz = crate::sync_v2::gzip_json(&kb_body)?;
        let kb_len = kb_gz.len() as u64;
        put_gzip_object(cfg, &format!("{}kb-meta.json", prefix), kb_gz).await?;
        tally.add("知识库索引", 1, kb_len);
    }

    // 4. 更新当前指针（最后上传，保证手机不会读到缺包的版本）
    st.packs.push(SyncPackRef { seq: new_seq, key: pack_key.clone() });
    let keep_n = cfg.keep.clamp(10, 120) as usize;
    if st.packs.len() > keep_n {
        let drop_n = st.packs.len() - keep_n;
        st.packs.drain(0..drop_n);
    }
    let mut media_keys: Vec<String> = media_set.into_iter().collect();
    media_keys.sort();
    let current_body = json!({
        "protocol": 2,
        "writerEpoch": st.writer_epoch,
        "seq": new_seq,
        "createdAt": created_at,
        "manifest": current_manifest,
        "snapshot": {"seq": snapshot_seq, "key": snapshot_key},
        "packs": st.packs,
        "writer": "cloudcat-desktop"
    });
    let current_gz = crate::sync_v2::gzip_json(&current_body)?;
    let current_len = current_gz.len() as u64;
    put_gzip_object(cfg, &current_key, current_gz).await?;
    tally.add("当前指针", 1, current_len);

    // 5. 成功后才更新本地同步状态
    st.protocol = 2;
    st.seq = new_seq;
    st.manifest = current_manifest;
    st.snapshot_seq = snapshot_seq;
    st.snapshot_key = snapshot_key;
    st.media_keys = media_keys;
    let mut img_keys: BTreeSet<String> = st.image_keys.iter().cloned().collect();
    img_keys.extend(new_image_keys);
    st.image_keys = img_keys.into_iter().collect();
    st.media_version = 3;
    if force_contacts { st.contacts_resync_version = CONTACTS_RESYNC_VERSION; }
    st.last_upload_at = created_at;
    st.last_error.clear();
    save_sync_state(data_dir, &st)?;

    Ok(json!({
        "ok": true,
        "uploaded": true,
        "seq": new_seq,
        "writerEpoch": st.writer_epoch,
        "entities": st.manifest.len(),
        "changes": pack_body.get("changes").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0),
        "deleted": pack_body.get("deleted").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0),
        "snapshotSeq": st.snapshot_seq,
        "snapshotUploaded": need_snapshot,
        "resetReason": reset_reason,
        "uploadedFiles": tally.files,
        "uploadedBytes": tally.bytes,
        "uploadBreakdown": tally.breakdown_json(),
        "lastUploadAt": st.last_upload_at
    }))
}

/// 读取本地 OSS 同步状态（不含密钥）
pub fn sync_status(cfg: &OssConfig, data_dir: &Path) -> Value {
    let st = load_sync_state(data_dir);
    let remote_prefix = cfg.sync_prefix();
    json!({
        "protocol": 2,
        "ready": cfg.is_ready(),
        "syncMode": if cfg.sync_mode.is_empty() { "lan" } else { cfg.sync_mode.as_str() },
        "syncPrefix": remote_prefix,
        "syncAuto": cfg.sync_auto,
        "writerEpoch": st.writer_epoch,
        "seq": st.seq,
        "entities": st.manifest.len(),
        "snapshotSeq": st.snapshot_seq,
        "snapshotKey": st.snapshot_key,
        "lastUploadAt": st.last_upload_at,
        "lastError": st.last_error
    })
}

/// 不修改任何服务端状态，仅检查当前指针是否可读、是否与本机对齐（不泄露密钥）
pub async fn check_sync_target(cfg: &OssConfig, data_dir: &Path) -> Result<Value, String> {
    if !cfg.is_ready() {
        return Err("尚未配置 OSS（endpoint / bucket / AccessKey）".into());
    }
    let prefix = cfg.sync_prefix();
    let key = format!("{}current.json", prefix);
    let remote = get_object(cfg, &key).await?;
    let local = load_sync_state(data_dir);
    match remote {
        Some(bytes) => {
            let v = gunzip_json(&bytes)?;
            let r_seq = v.get("seq").and_then(|x| x.as_u64()).unwrap_or(0);
            let r_epoch = v.get("writerEpoch").and_then(|x| x.as_str()).unwrap_or("");
            Ok(json!({
                "ok": true,
                "exists": true,
                "remoteSeq": r_seq,
                "remoteWriterEpoch": r_epoch,
                "localSeq": local.seq,
                "aligned": local.seq == r_seq && local.writer_epoch == r_epoch,
                "syncPrefix": prefix,
                "entities": v.get("manifest").and_then(|m| m.as_object()).map(|m| m.len()).unwrap_or(0),
                "snapshotSeq": v.pointer("/snapshot/seq").and_then(|x| x.as_u64()).unwrap_or(0)
            }))
        }
        None => Ok(json!({
            "ok": true,
            "exists": false,
            "syncPrefix": prefix,
            "localSeq": local.seq,
            "aligned": false
        }))
    }
}


#[cfg(test)]
mod tests {
    use super::UploadTally;

    #[test]
    fn upload_tally_counts_files_bytes_and_merges_labels() {
        let mut t = UploadTally::default();
        t.add("图片", 2, 3000);
        t.add("媒体对象", 1, 500);
        t.add("媒体对象", 2, 700);
        t.add("增量包", 0, 0);
        assert_eq!(t.files, 5);
        assert_eq!(t.bytes, 4200);
        let j = t.breakdown_json();
        assert_eq!(j.len(), 2);
        assert_eq!(j[0]["label"], "图片");
        assert_eq!(j[0]["files"], 2);
        assert_eq!(j[0]["bytes"], 3000);
        assert_eq!(j[1]["label"], "媒体对象");
        assert_eq!(j[1]["files"], 3);
        assert_eq!(j[1]["bytes"], 1200);
    }
}
