//! 待办/笔记提醒的系统日历同步（macOS EventKit）。
//!
//! 目的：把云猫笔记里的提醒写入专属日历「云猫笔记提醒」，并为每个事件设置到期警报，
//! 这样即使云猫笔记窗口关闭甚至应用退出，macOS 日历/通知中心仍会按时弹出原生提醒。
//!
//! 设计要点：
//! - 只写专属日历（找不到时自动创建）；极端情况下回退到默认日历，也只增删带
//!   `cloudcat-reminder://` URL 标记的事件，绝不触碰用户的其它日程。
//! - 每个事件 URL 携带「提醒 key 哈希 + 内容签名哈希」，同步时按签名做增量更新，
//!   避免每次保存都删除重建全部事件造成系统日历同步抖动。
//! - 应用退出后依旧有效，因为提醒由系统日历数据库和 CalendarAgent 投递，不依赖云猫进程。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const CAL_TITLE: &str = "云猫笔记提醒";
const MARKER_PREFIX: &str = "cloudcat-reminder://reminder/";
const STATE_FILE: &str = "reminder-calendar.json";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarReminderItem {
    #[serde(default)]
    pub key: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub body: String,
    /// 毫秒级时间戳（提醒触发时间）
    pub at: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct CalendarSyncState {
    #[serde(default)]
    calendar_id: String,
    #[serde(default)]
    calendar_title: String,
    #[serde(default)]
    fallback_default: bool,
    #[serde(default)]
    updated_at: i64,
}

fn load_state(data_dir: &Path) -> CalendarSyncState {
    std::fs::read_to_string(data_dir.join(STATE_FILE))
        .ok()
        .and_then(|s| serde_json::from_str::<CalendarSyncState>(&s).ok())
        .unwrap_or_default()
}

fn save_state(data_dir: &Path, st: &CalendarSyncState) {
    let _ = std::fs::create_dir_all(data_dir);
    if let Ok(s) = serde_json::to_string_pretty(st) {
        let tmp = data_dir.join(STATE_FILE).with_extension("json.tmp");
        if std::fs::write(&tmp, s).is_ok() {
            let _ = std::fs::rename(&tmp, data_dir.join(STATE_FILE));
        }
    }
}

/// 异步执行日历同步；不会因为权限拒绝或非 macOS 平台返回 Err，而是用 JSON 状态回传给前端。
pub async fn sync(data_dir: PathBuf, items: Vec<CalendarReminderItem>) -> Value {
    #[cfg(target_os = "macos")]
    {
        match tauri::async_runtime::spawn_blocking(move || imp::sync_blocking(&data_dir, items)).await {
            Ok(Ok(v)) => v,
            Ok(Err(e)) => json!({"ok": false, "authorized": false, "status": "error", "error": e, "count": 0}),
            Err(e) => json!({"ok": false, "authorized": false, "status": "error", "error": format!("系统日历同步任务失败: {e}"), "count": 0}),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (data_dir, items);
        json!({
            "ok": true,
            "authorized": false,
            "unsupported": true,
            "status": "unsupported",
            "error": "系统日历提醒仅支持 macOS",
            "count": 0
        })
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{
        load_state, save_state, CalendarReminderItem, CalendarSyncState, CAL_TITLE, MARKER_PREFIX,
        STATE_FILE,
    };
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::Bool;
    use objc2_event_kit::{
        EKAlarm, EKAuthorizationStatus, EKCalendar, EKEntityType, EKEvent, EKEventStore,
        EKSource, EKSourceType, EKSpan,
    };
    use objc2_foundation::{
        NSArray, NSDate, NSError, NSString, NSURL,
    };
    use serde_json::{json, Value};
    use std::collections::{HashMap, HashSet};
    use std::path::Path;
    use std::sync::{Condvar, Mutex, OnceLock};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    const MAX_EVENTS: usize = 96;
    const MAX_AHEAD_SECS: f64 = 62.0 * 86400.0;
    const CLEAN_PAST_SECS: f64 = 366.0 * 86400.0;
    const EVENT_DURATION_SECS: f64 = 600.0; // 事件本身占 10 分钟，提醒在开始时刻触发

    fn status_name(s: EKAuthorizationStatus) -> &'static str {
        if s == EKAuthorizationStatus::FullAccess {
            "fullAccess"
        } else if s == EKAuthorizationStatus::WriteOnly {
            "writeOnly"
        } else if s == EKAuthorizationStatus::Denied {
            "denied"
        } else if s == EKAuthorizationStatus::Restricted {
            "restricted"
        } else if s == EKAuthorizationStatus::NotDetermined {
            "notDetermined"
        } else {
            "unknown"
        }
    }

    struct CalendarAuthSlot {
        pending: bool,
        granted: Option<bool>,
    }
    fn auth_slot() -> &'static (Mutex<CalendarAuthSlot>, Condvar) {
        static SLOT: OnceLock<(Mutex<CalendarAuthSlot>, Condvar)> = OnceLock::new();
        SLOT.get_or_init(|| {
            (
                Mutex::new(CalendarAuthSlot { pending: false, granted: None }),
                Condvar::new(),
            )
        })
    }

    fn now_secs() -> f64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0)
    }

    fn ns_err(e: &NSError) -> String {
        e.localizedDescription().to_string()
    }

    fn find_existing_calendar(
        store: &EKEventStore,
        state: &CalendarSyncState,
    ) -> Option<Retained<EKCalendar>> {
        if !state.calendar_id.is_empty() {
            let id = NSString::from_str(&state.calendar_id);
            if let Some(c) = unsafe { store.calendarWithIdentifier(&id) } {
                if unsafe { c.allowsContentModifications() } {
                    return Some(c);
                }
            }
        }
        let cals = unsafe { store.calendarsForEntityType(EKEntityType::Event) };
        for c in cals.iter() {
            let title = unsafe { c.title() }.to_string();
            if title == CAL_TITLE && unsafe { c.allowsContentModifications() } {
                return Some(c);
            }
        }
        None
    }

    fn create_dedicated_calendar(store: &EKEventStore) -> Result<Retained<EKCalendar>, String> {
        let sources = unsafe { store.sources() };
        let mut chosen: Option<Retained<EKSource>> = None;
        // 优先写入本机日历账户（On My Mac），避免把提醒事件自动同步到云账户/手机
        for s in sources.iter() {
            if unsafe { s.sourceType() } == EKSourceType::Local {
                chosen = Some(s);
                break;
            }
        }
        if chosen.is_none() {
            for s in sources.iter() {
                if unsafe { s.sourceType() } == EKSourceType::CalDAV {
                    chosen = Some(s);
                    break;
                }
            }
        }
        if chosen.is_none() {
            if let Some(def) = unsafe { store.defaultCalendarForNewEvents() } {
                chosen = unsafe { def.source() };
            }
        }
        if chosen.is_none() {
            for s in sources.iter() {
                let t = unsafe { s.sourceType() };
                if t != EKSourceType::Subscribed && t != EKSourceType::Birthdays {
                    chosen = Some(s);
                    break;
                }
            }
        }
        let source = chosen.ok_or_else(|| "找不到可用的系统日历账户".to_string())?;
        let cal = unsafe { EKCalendar::calendarForEntityType_eventStore(EKEntityType::Event, store) };
        unsafe {
            cal.setTitle(&NSString::from_str(CAL_TITLE));
            cal.setSource(Some(&source));
            store
                .saveCalendar_commit_error(&cal, true)
                .map_err(|e| format!("创建系统日历失败: {}", ns_err(&e)))?;
        }
        Ok(cal)
    }

    fn event_marker_url(ev: &EKEvent) -> Option<String> {
        let url = unsafe { ev.URL() }?;
        let s = url.absoluteString()?;
        Some(s.to_string())
    }

    pub(super) fn log_lines(title: &str, subtitle: &str, body: &str) -> String {
        let mut notes = String::new();
        if !subtitle.trim().is_empty() {
            notes.push_str(subtitle.trim());
            notes.push('\n');
        }
        if !body.trim().is_empty() {
            notes.push_str(body.trim());
        }
        notes.push_str("\n—— 来自云猫笔记（应用退出后也会由系统日历提醒）");
        format!("云猫笔记：{}", title.trim()).chars().take(180).collect::<String>().replace('\n', " ").to_string() + "\n" + &notes
    }

    pub(super) fn make_event_url(key: &str, title: &str, subtitle: &str, body: &str, at_ms: f64) -> String {
        let clean_key = if key.trim().is_empty() {
            format!("{}|{}", title.trim(), at_ms.round())
        } else {
            key.trim().to_string()
        };
        let key_hash = crate::sync_v2::sha256_hex(clean_key.as_bytes());
        let sig_src = format!(
            "{}\n{}\n{}\n{}\n{:.0}",
            title.trim(),
            subtitle.trim(),
            body.trim(),
            at_ms.round(),
            at_ms
        );
        let sig_hash = crate::sync_v2::sha256_hex(sig_src.as_bytes());
        format!("{}{}/{}", MARKER_PREFIX, &key_hash[..16], &sig_hash[..16])
    }

    pub(super) fn sync_blocking(data_dir: &Path, items: Vec<CalendarReminderItem>) -> Result<Value, String> {
        let store = unsafe { EKEventStore::new() };
        let mut state = load_state(data_dir);
        let now = now_secs();
        let now_ms = now * 1000.0;

        // 只保留未来 60 天内的有效提醒，按时间排序并限制数量
        let mut desired_items: Vec<&CalendarReminderItem> = items
            .iter()
            .filter(|it| {
                it.at.is_finite()
                    && it.at > now_ms + 1000.0
                    && it.at <= now_ms + MAX_AHEAD_SECS * 1000.0
            })
            .collect();
        desired_items.sort_by(|a, b| a.at.partial_cmp(&b.at).unwrap_or(std::cmp::Ordering::Equal));
        desired_items.truncate(MAX_EVENTS);

        let mut status = unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
        let authorized = |s: EKAuthorizationStatus| {
            s == EKAuthorizationStatus::FullAccess
        };

        // 没有可写入的提醒时不主动弹权限框（例如只是清理/关闭开关）
        if status == EKAuthorizationStatus::NotDetermined && !desired_items.is_empty() {
            let (lock, cv) = auth_slot();
            let mut slot = lock.lock().unwrap_or_else(|e| e.into_inner());
            let mut keep_block = None;
            if slot.granted.is_none() && !slot.pending {
                slot.pending = true;
                drop(slot);
                let block = RcBlock::new(move |granted: Bool, _err: *mut NSError| {
                    let (l2, cv2) = auth_slot();
                    if let Ok(mut g) = l2.lock() {
                        g.pending = false;
                        g.granted = Some(granted.as_bool());
                        cv2.notify_all();
                    }
                });
                unsafe {
                    store.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&block).cast());
                }
                keep_block = Some(block);
                slot = lock.lock().unwrap_or_else(|e| e.into_inner());
            }
            if slot.granted.is_none() {
                let (g2, _) = cv
                    .wait_timeout_while(slot, Duration::from_secs(180), |g| g.granted.is_none())
                    .unwrap_or_else(|e| e.into_inner());
                slot = g2;
            }
            let outcome = slot.granted;
            drop(slot);
            drop(keep_block);
            match outcome {
                Some(true) => {
                    status = EKAuthorizationStatus::FullAccess;
                }
                Some(false) => {
                    status = unsafe {
                        EKEventStore::authorizationStatusForEntityType(EKEntityType::Event)
                    };
                }
                None => {
                    return Ok(json!({
                        "ok": true,
                        "authorized": false,
                        "status": "notDetermined",
                        "pending": true,
                        "count": 0,
                        "error": "等待用户确认日历权限"
                    }));
                }
            }
        }

        if !authorized(status) {
            return Ok(json!({
                "ok": true,
                "authorized": false,
                "status": status_name(status),
                "count": 0,
                "error": match status {
                    EKAuthorizationStatus::Denied => "日历权限已被拒绝，请在 系统设置 → 隐私与安全性 → 日历 中允许云猫笔记",
                    EKAuthorizationStatus::Restricted => "系统限制了日历访问权限",
                    EKAuthorizationStatus::WriteOnly => "需要完整的日历访问权限才能同步提醒，请在系统设置中调整",
                    EKAuthorizationStatus::NotDetermined => "尚未获得日历权限",
                    _ => "未获得日历权限",
                }
            }));
        }

        let mut fallback_warning: Option<String> = None;
        let existing_cal = find_existing_calendar(&store, &state);
        let cal: Option<Retained<EKCalendar>> = if let Some(c) = existing_cal {
            Some(c)
        } else if desired_items.is_empty() {
            None
        } else {
            match create_dedicated_calendar(&store) {
                Ok(c) => Some(c),
                Err(e) => match unsafe { store.defaultCalendarForNewEvents() } {
                    Some(def) => {
                        fallback_warning = Some(e);
                        Some(def)
                    }
                    None => {
                        let _ = STATE_FILE;
                        return Err(format!("无法创建系统提醒日历：{e}"));
                    }
                },
            }
        };

        let Some(cal) = cal else {
            return Ok(json!({
                "ok": true,
                "authorized": true,
                "status": status_name(status),
                "calendar": Value::Null,
                "count": 0,
                "created": 0,
                "unchanged": 0,
                "removed": 0,
                "updatedAt": (now_ms) as i64
            }));
        };

        let cal_id = unsafe { cal.calendarIdentifier() }.to_string();
        let cal_title = unsafe { cal.title() }.to_string();
        let is_fallback = cal_title != CAL_TITLE;
        state.calendar_id = cal_id.clone();
        state.calendar_title = cal_title.clone();
        state.fallback_default = is_fallback;
        state.updated_at = now_ms as i64;

        // 读取专属日历在 [过去一年, 未来 62 天] 内的带标记事件
        let start_date = NSDate::dateWithTimeIntervalSince1970(now - CLEAN_PAST_SECS);
        let end_date = NSDate::dateWithTimeIntervalSince1970(now + MAX_AHEAD_SECS + 86400.0);
        let cal_arr = NSArray::from_retained_slice(&[cal.clone()]);
        let pred = unsafe {
            store.predicateForEventsWithStartDate_endDate_calendars(
                &start_date,
                &end_date,
                Some(&cal_arr),
            )
        };
        let existing = unsafe { store.eventsMatchingPredicate(&pred) };
        let mut existing_by_url: HashMap<String, Retained<EKEvent>> = HashMap::new();
        for ev in existing.iter() {
            if let Some(url) = event_marker_url(&ev) {
                if url.starts_with(MARKER_PREFIX) {
                    existing_by_url.entry(url).or_insert(ev);
                }
            }
        }

        // 目标事件集合
        let mut desired: Vec<(String, &CalendarReminderItem)> = Vec::new();
        let mut seen_urls: HashSet<String> = HashSet::new();
        for it in desired_items {
            let title = if it.title.trim().is_empty() { "未命名提醒" } else { it.title.trim() };
            let url = make_event_url(&it.key, title, &it.subtitle, &it.body, it.at);
            if !seen_urls.insert(url.clone()) {
                continue;
            }
            desired.push((url, it));
        }

        let mut created = 0usize;
        let mut unchanged = 0usize;
        let mut removed = 0usize;
        let mut dirty = false;

        // 删除不再需要的旧提醒（包括已完成/已删除/改动过的）
        let desired_urls: HashSet<&String> = desired.iter().map(|(u, _)| u).collect();
        for (url, ev) in existing_by_url.iter() {
            if !desired_urls.contains(url) {
                unsafe {
                    match store.removeEvent_span_commit_error(ev, EKSpan::ThisEvent, false) {
                        Ok(()) => {
                            removed += 1;
                            dirty = true;
                        }
                        Err(e) => return Err(format!("清理旧日历提醒失败: {}", ns_err(&e))),
                    }
                }
            }
        }

        // 新增或按签名保持不变的提醒
        for (url, it) in desired.iter() {
            if existing_by_url.contains_key(url) {
                unchanged += 1;
                continue;
            }
            let title = if it.title.trim().is_empty() { "未命名提醒" } else { it.title.trim() };
            let fixed_title: String = title.chars().take(100).collect();
            let notes = log_lines(&fixed_title, &it.subtitle, &it.body);
            let at_secs = it.at / 1000.0;
            let ev = unsafe { EKEvent::eventWithEventStore(&store) };
            unsafe {
                ev.setCalendar(Some(&cal));
                ev.setTitle(Some(&NSString::from_str(&format!("云猫笔记：{}", fixed_title))));
                ev.setNotes(Some(&NSString::from_str(&notes)));
                ev.setStartDate(Some(&NSDate::dateWithTimeIntervalSince1970(at_secs)));
                ev.setEndDate(Some(&NSDate::dateWithTimeIntervalSince1970(
                    at_secs + EVENT_DURATION_SECS,
                )));
                let alarm = EKAlarm::alarmWithRelativeOffset(0.0);
                // 不指定 soundName：使用系统默认的日历显示提醒（带系统默认提示音）
                ev.addAlarm(&alarm);
                if let Some(nsurl) = NSURL::URLWithString(&NSString::from_str(url)) {
                    ev.setURL(Some(&nsurl));
                }
                match store.saveEvent_span_commit_error(&ev, EKSpan::ThisEvent, false) {
                    Ok(()) => {
                        created += 1;
                        dirty = true;
                    }
                    Err(e) => {
                        let _ = store.reset();
                        return Err(format!("写入系统日历失败: {}", ns_err(&e)));
                    }
                }
            }
        }

        if dirty {
            unsafe {
                store
                    .commit()
                    .map_err(|e| format!("保存系统日历失败: {}", ns_err(&e)))?;
            }
        }
        save_state(data_dir, &state);

        let mut out = json!({
            "ok": true,
            "authorized": true,
            "status": status_name(status),
            "calendar": cal_title,
            "calendarId": cal_id,
            "fallbackDefault": is_fallback,
            "count": desired.len(),
            "created": created,
            "unchanged": unchanged,
            "removed": removed,
            "updatedAt": now_ms as i64
        });
        if let Some(w) = fallback_warning {
            out["warning"] = json!(w);
        }
        Ok(out)
    }
}
#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::imp::*;
    use super::*;

    #[test]
    fn event_url_is_stable_and_changes_with_content() {
        let a = make_event_url("todo|1", "交周报", "待办提醒", "到期 09:00", 1_800_000_000_000.0);
        let b = make_event_url("todo|1", "交周报", "待办提醒", "到期 09:00", 1_800_000_000_000.0);
        let c = make_event_url("todo|1", "交周报", "待办提醒", "到期 09:00", 1_800_000_060_000.0);
        let d = make_event_url("todo|1", "交月报", "待办提醒", "到期 09:00", 1_800_000_000_000.0);
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_ne!(a, d);
        assert!(a.starts_with(MARKER_PREFIX));
        assert!(a.len() > MARKER_PREFIX.len() + 20);
    }

    #[test]
    fn event_notes_include_source_hint() {
        let notes = log_lines("交周报", "待办提醒 · 到期提醒", "到期 09:00");
        assert!(notes.contains("云猫笔记：交周报"));
        assert!(notes.contains("待办提醒 · 到期提醒"));
        assert!(notes.contains("到期 09:00"));
        assert!(notes.contains("应用退出后也会由系统日历提醒"));
    }

    #[test]
    fn sync_with_no_items_never_prompts_or_panics() {
        let dir = std::env::temp_dir().join(format!("cloudcat-cal-test-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let res = sync_blocking(&dir, Vec::new()).expect("sync with empty items should not error");
        assert_eq!(res.get("ok").and_then(|v| v.as_bool()), Some(true));
        assert_eq!(res.get("count").and_then(|v| v.as_u64()), Some(0));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
