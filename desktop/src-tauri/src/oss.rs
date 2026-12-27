//! 阿里云 OSS：数据库备份 + 增量同步对象（V1 签名，HMAC-SHA1）。
//! 不依赖第三方 SDK，只用 reqwest + hmac + sha1，便于跨平台编译。

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use flate2::read::GzDecoder;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::Sha1;
use std::collections::{BTreeMap, BTreeSet};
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
    #[serde(default)]
    pub packs: Vec<SyncPackRef>,
    #[serde(default, rename = "lastUploadAt")]
    pub last_upload_at: i64,
    #[serde(default, rename = "lastError")]
    pub last_error: String,
}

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
    }

    // 媒体对象版本 2：修复 inline_assets 含空格路径截断后的历史媒体 HTML 需要全量重建一次
    let refresh_all_media = st.media_version < 2;
    let pack = crate::sync_v2::build_pack_against_manifest_opts(snap, data_dir, &st.manifest, refresh_all_media);
    let current_manifest = pack.new_manifest.clone();

    // 无变化且远端指针正常：不上传新包
    if st.seq > 0 && pack.changes.is_empty() && pack.deleted.is_empty() && pack.media_objects.is_empty() {
        st.last_error.clear();
        st.last_upload_at = chrono::Utc::now().timestamp_millis();
        if refresh_all_media { st.media_version = 2; }
        let _ = save_sync_state(data_dir, &st);
        return Ok(json!({
            "ok": true,
            "uploaded": false,
            "unchanged": true,
            "seq": st.seq,
            "writerEpoch": st.writer_epoch,
            "entities": current_manifest.len(),
            "lastUploadAt": st.last_upload_at
        }));
    }

    let new_seq = st.seq + 1;
    let mut media_set: BTreeSet<String> = st.media_keys.iter().cloned().collect();

    // 1. 先上传增量媒体对象（图片完整 HTML，gzip JSON）
    for (key, bytes) in &pack.media_objects {
        let full_key = format!("{}{}", prefix, key);
        put_gzip_object(cfg, &full_key, bytes.clone()).await?;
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
    put_gzip_object(cfg, &format!("{}{}", prefix, pack_key), pack_gz).await?;

    // 3. 按需上传全量快照（首次/重置，或每 30 个包）
    let need_snapshot = reset || st.snapshot_seq == 0 || new_seq.saturating_sub(st.snapshot_seq) >= 30;
    let mut snapshot_seq = st.snapshot_seq;
    let mut snapshot_key = st.snapshot_key.clone();
    if need_snapshot {
        let (snap_changes, snap_media_objects, snap_media_keys) =
            crate::sync_v2::build_full_snapshot_changes(snap, data_dir);
        for (key, bytes) in snap_media_objects {
            if !media_set.contains(&key) {
                put_gzip_object(cfg, &format!("{}{}", prefix, key), bytes).await?;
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
        put_gzip_object(cfg, &format!("{}{}", prefix, snapshot_key), snap_gz).await?;
        snapshot_seq = new_seq;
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
    put_gzip_object(cfg, &current_key, current_gz).await?;

    // 5. 成功后才更新本地同步状态
    st.protocol = 2;
    st.seq = new_seq;
    st.manifest = current_manifest;
    st.snapshot_seq = snapshot_seq;
    st.snapshot_key = snapshot_key;
    st.media_keys = media_keys;
    st.media_version = 2;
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
