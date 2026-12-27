use rusqlite::{Connection, OptionalExtension};
use std::path::{Path, PathBuf};

/// 数据库文件名，与浏览器方案保持一致，便于直接迁移
pub const DB_NAME: &str = "cloudcat.db";

pub fn db_path(data_dir: &Path) -> PathBuf {
    data_dir.join(DB_NAME)
}

/// 打开（必要时创建）数据库，并确保表结构与浏览器方案兼容
pub fn open(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建数据目录失败: {e}"))?;
    }
    let conn = Connection::open(path).map_err(|e| format!("打开数据库失败: {e}"))?;
    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(|e| format!("设置 WAL 失败: {e}"))?;
    conn.pragma_update(None, "synchronous", "NORMAL")
        .map_err(|e| format!("设置 synchronous 失败: {e}"))?;
    conn.busy_timeout(std::time::Duration::from_secs(10))
        .map_err(|e| format!("设置 busy_timeout 失败: {e}"))?;

    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS app_state (
            key        TEXT PRIMARY KEY,
            value      TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS meta (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| format!("建表失败: {e}"))?;

    conn.execute(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')",
        [],
    )
    .ok();

    Ok(conn)
}

/// 读取整包状态（与浏览器方案同构：一行 JSON）
pub fn load_state(conn: &Connection) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM app_state WHERE key = 'state'",
        [],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .map_err(|e| format!("读取状态失败: {e}"))
}

/// 写入整包状态
pub fn save_state(conn: &Connection, json: &str) -> Result<(), String> {
    let now = chrono::Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES ('state', ?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![json, now],
    )
    .map_err(|e| format!("写入状态失败: {e}"))?;
    Ok(())
}

/// 生成一份一致的快照文件（WAL 模式下直接复制可能丢数据，用 VACUUM INTO）
pub fn snapshot(conn: &Connection, dest: &Path) -> Result<(), String> {
    if dest.exists() {
        std::fs::remove_file(dest).map_err(|e| format!("清理旧快照失败: {e}"))?;
    }
    let p = dest.to_string_lossy().replace('\'', "''");
    conn.execute_batch(&format!("VACUUM INTO '{p}'"))
        .map_err(|e| format!("生成快照失败: {e}"))?;
    Ok(())
}

pub fn db_size(path: &Path) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// 拆分存储：通用 KV 写入（key 形如 doc:<id> / rev:<docId>）
pub fn save_kv(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    let now = chrono::Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, value, now],
    )
    .map_err(|e| format!("写入数据失败: {e}"))?;
    Ok(())
}

/// 删除某个 KV（清理已删除文档的正文/历史）
pub fn delete_kv(conn: &Connection, key: &str) -> Result<(), String> {
    conn.execute("DELETE FROM app_state WHERE key = ?1", rusqlite::params![key])
        .map_err(|e| format!("删除数据失败: {e}"))?;
    Ok(())
}

/// 按 key 前缀读取全部 KV（doc: / rev:）
pub fn load_kv_prefix(conn: &Connection, prefix: &str) -> Result<Vec<(String, String)>, String> {
    let mut stmt = conn
        .prepare("SELECT key, value FROM app_state WHERE key LIKE ?1")
        .map_err(|e| e.to_string())?;
    let like = format!("{}%", prefix);
    let rows = stmt
        .query_map(rusqlite::params![like], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}
