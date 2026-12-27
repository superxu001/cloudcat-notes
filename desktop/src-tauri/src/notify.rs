#![allow(deprecated)]
//! 待办系统通知：使用 macOS 原生 NSUserNotificationCenter。
//!
//! 说明：本机应用是 ad-hoc 签名，macOS 的 UNUserNotificationCenter 会拒绝授权，
//! 因此使用仍被系统支持且可弹出通知中心横幅的 NSUserNotification 接口；
//! 支持立即通知、后台定时通知（到点由系统弹出，应用隐藏/在后台也能显示）以及点击回跳。

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledTodoNotification {
    pub task_id: String,
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub body: String,
    /// 毫秒级时间戳
    pub at: f64,
}

pub fn init(_app: tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    imp::init(_app);
}

pub fn deliver(_title: &str, _subtitle: &str, _body: &str, _task_id: &str, _sound: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return imp::deliver(_title, _subtitle, _body, _task_id, _sound);
    #[cfg(not(target_os = "macos"))]
    Ok(())
}

pub fn replace_scheduled(items: Vec<ScheduledTodoNotification>) -> Result<usize, String> {
    #[cfg(target_os = "macos")]
    return imp::replace_scheduled(items);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = items;
        Ok(0)
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::ScheduledTodoNotification;
    use std::sync::OnceLock;
    use std::time::{SystemTime, UNIX_EPOCH};

    use objc2::rc::Retained;
    use objc2::runtime::{NSObject, ProtocolObject};
    use objc2::{define_class, msg_send, AnyThread, ClassType};
    use objc2_foundation::{
        NSArray, NSDate, NSObjectProtocol, NSString, NSUserNotification, NSUserNotificationCenter,
        NSUserNotificationCenterDelegate, NSUserNotificationDefaultSoundName,
    };
    use tauri::{AppHandle, Emitter, Manager};

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static DELEGATE: OnceLock<Retained<NotifyDelegate>> = OnceLock::new();

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "CloudCatNotificationDelegate"]
        struct NotifyDelegate;

        unsafe impl NSObjectProtocol for NotifyDelegate {}

        unsafe impl NSUserNotificationCenterDelegate for NotifyDelegate {
            #[unsafe(method(userNotificationCenter:shouldPresentNotification:))]
            fn should_present(
                &self,
                _center: &NSUserNotificationCenter,
                _notification: &NSUserNotification,
            ) -> bool {
                // 应用在前台（包括窗口隐藏）时也正常弹出系统通知
                true
            }

            #[unsafe(method(userNotificationCenter:didActivateNotification:))]
            fn did_activate(
                &self,
                _center: &NSUserNotificationCenter,
                notification: &NSUserNotification,
            ) {
                let Some(ident) = notification.identifier() else { return; };
                let ident = ident.to_string();
                let Some(task_id) = ident.strip_prefix("todo:") else { return; };
                if task_id.starts_with("test-") {
                    return;
                }
                let task_id = task_id.to_string();
                if let Some(app) = APP_HANDLE.get() {
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.show();
                        let _ = w.unminimize();
                        let _ = w.set_focus();
                    }
                    let _ = app.emit(
                        "todo-notification-clicked",
                        serde_json::json!({ "taskId": task_id }),
                    );
                }
            }
        }
    );

    impl NotifyDelegate {
        fn new() -> Retained<Self> {
            unsafe { msg_send![Self::class(), new] }
        }
    }

    pub fn init(app: AppHandle) {
        let _ = APP_HANDLE.set(app);
        if DELEGATE.get().is_some() {
            return;
        }
        let _ = DELEGATE.set(NotifyDelegate::new());
        let Some(delegate) = DELEGATE.get() else { return; };
        let center = NSUserNotificationCenter::defaultUserNotificationCenter();
        // SAFETY: delegate 保存在静态 OnceLock 中，生命周期覆盖整个进程。
        unsafe { center.setDelegate(Some(ProtocolObject::from_ref(&**delegate))) };
    }

    fn make_notification(
        title: &str,
        subtitle: &str,
        body: &str,
        identifier: &str,
        sound: bool,
    ) -> Retained<NSUserNotification> {
        let n = NSUserNotification::init(NSUserNotification::alloc());
        n.setTitle(Some(&NSString::from_str(title)));
        if !subtitle.is_empty() {
            n.setSubtitle(Some(&NSString::from_str(subtitle)));
        }
        if !body.is_empty() {
            n.setInformativeText(Some(&NSString::from_str(body)));
        }
        n.setIdentifier(Some(&NSString::from_str(identifier)));
        n.setHasActionButton(true);
        n.setActionButtonTitle(&NSString::from_str("查看待办"));
        if sound {
            n.setSoundName(Some(unsafe { NSUserNotificationDefaultSoundName }));
        }
        n
    }

    pub fn deliver(
        title: &str,
        subtitle: &str,
        body: &str,
        task_id: &str,
        sound: bool,
    ) -> Result<(), String> {
        let ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let identifier = if task_id.trim().is_empty() || task_id.starts_with("test-") {
            format!("todo:test-{ms}")
        } else {
            format!("todo:{}", task_id.trim())
        };
        let n = make_notification(title, subtitle, body, &identifier, sound);
        NSUserNotificationCenter::defaultUserNotificationCenter().deliverNotification(&n);
        Ok(())
    }

    pub fn replace_scheduled(items: Vec<ScheduledTodoNotification>) -> Result<usize, String> {
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        let mut list: Vec<Retained<NSUserNotification>> = Vec::new();
        for it in items {
            let at_secs = it.at / 1000.0;
            if !at_secs.is_finite() || at_secs <= now_secs + 0.5 {
                continue;
            }
            let identifier = format!("todo:{}", it.task_id.trim());
            let n = make_notification(&it.title, &it.subtitle, &it.body, &identifier, true);
            let date = NSDate::dateWithTimeIntervalSince1970(at_secs);
            n.setDeliveryDate(Some(&date));
            list.push(n);
        }
        let count = list.len();
        let arr = NSArray::from_retained_slice(&list);
        let center = NSUserNotificationCenter::defaultUserNotificationCenter();
        center.setScheduledNotifications(&arr);
        Ok(count)
    }
}
