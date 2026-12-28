//! 开源版 · 检查更新：读取 GitHub Release 最新版本，下载对应平台的安装包到系统下载目录。
//! 前端在「设置 → 关于 → 检查更新」中调用。

use serde::Serialize;
use std::time::Duration;
use tauri::Manager;

/// 开源仓库（公开）
const RELEASE_REPO: &str = "superxu001/cloudcat-notes";
/// GitHub 要求提供 User-Agent
const UA: &str = concat!("cloudcat-notes/", env!("CARGO_PKG_VERSION"));

#[derive(Serialize)]
pub struct ReleaseAsset {
    pub name: String,
    pub size: u64,
    /// browser_download_url
    pub url: String,
    /// GitHub API 返回的资产摘要（sha256:...），旧接口没有该字段时为空
    pub sha256: String,
}

#[derive(Serialize)]
pub struct LatestRelease {
    pub tag: String,
    pub name: String,
    pub notes: String,
    pub html_url: String,
    pub published_at: String,
    pub assets: Vec<ReleaseAsset>,
}

fn txt(v: &serde_json::Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

/// 拉取仓库最新 Release（不含 draft / prerelease）。
#[tauri::command]
pub async fn github_latest_release() -> Result<LatestRelease, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(UA)
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let url = format!("https://api.github.com/repos/{RELEASE_REPO}/releases/latest");
    let resp = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("连接 GitHub 失败: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if status.as_u16() == 404 {
        return Err("GitHub 仓库尚未发布 Release".into());
    }
    if !status.is_success() {
        if status.as_u16() == 403 && text.to_lowercase().contains("rate limit") {
            return Err("GitHub 接口请求过于频繁，请稍后再试".into());
        }
        return Err(format!("GitHub 返回 HTTP {}", status.as_u16()));
    }
    let v: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("解析 Release 数据失败: {e}"))?;
    let assets = v
        .get("assets")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .map(|a| {
                    let digest = a.get("digest").and_then(|x| x.as_str()).unwrap_or("");
                    ReleaseAsset {
                        name: txt(a, "name"),
                        size: a.get("size").and_then(|x| x.as_u64()).unwrap_or(0),
                        url: txt(a, "browser_download_url"),
                        sha256: digest
                            .strip_prefix("sha256:")
                            .unwrap_or("")
                            .to_lowercase(),
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(LatestRelease {
        tag: txt(&v, "tag_name"),
        name: txt(&v, "name"),
        notes: txt(&v, "body"),
        html_url: txt(&v, "html_url"),
        published_at: txt(&v, "published_at"),
        assets,
    })
}

/// 下载 Release 资产到系统「下载」目录，返回保存后的绝对路径。
/// `sha256` 非空时校验文件摘要，不匹配则删除并报错。
#[tauri::command]
pub async fn github_download_update(
    app: tauri::AppHandle,
    url: String,
    file_name: String,
    sha256: Option<String>,
) -> Result<String, String> {
    let u = url.trim();
    if !u.starts_with("https://") {
        return Err("仅支持 https 下载地址".into());
    }
    let base = file_name
        .trim()
        .rsplit('/')
        .next()
        .unwrap_or("")
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let safe = if base.is_empty() || base.starts_with('.') {
        "cloudcat-notes-update".to_string()
    } else {
        base
    };
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| format!("无法定位下载目录: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建下载目录失败: {e}"))?;
    let target = dir.join(&safe);
    let part = dir.join(format!("{safe}.part"));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent(UA)
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {e}"))?;
    let resp = client
        .get(u)
        .send()
        .await
        .map_err(|e| format!("下载失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("下载失败: HTTP {}", resp.status().as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取安装包失败: {e}"))?;
    if bytes.len() < 1024 {
        return Err("下载的文件无效".into());
    }
    let expected = sha256.unwrap_or_default().trim().to_lowercase();
    if !expected.is_empty() && crate::sync_v2::sha256_hex(&bytes) != expected {
        return Err("安装包校验失败（SHA-256 不一致），请重试".into());
    }
    std::fs::write(&part, &bytes).map_err(|e| format!("保存安装包失败: {e}"))?;
    if target.exists() {
        let _ = std::fs::remove_file(&target);
    }
    std::fs::rename(&part, &target).map_err(|e| {
        let _ = std::fs::remove_file(&part);
        format!("保存安装包失败: {e}")
    })?;
    Ok(target.to_string_lossy().to_string())
}