//! 全局快捷键：通过 Carbon RegisterEventHotKey 注册系统级热键，用于唤起 / 隐藏主窗口。
//! 只允许同时注册一个组合键；更换或关闭时先卸载旧的。

use tauri::AppHandle;

#[cfg(target_os = "macos")]
mod imp {
    use super::AppHandle;
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use std::sync::{Mutex, OnceLock};
    use tauri::Manager;

    type EventHandlerProc = extern "C" fn(*mut c_void, *mut c_void, *mut c_void) -> i32;

    #[repr(C)]
    struct EventHotKeyID {
        signature: u32,
        id: u32,
    }

    #[repr(C)]
    struct EventTypeSpec {
        event_class: u32,
        event_kind: u32,
    }

    #[link(name = "Carbon", kind = "framework")]
    extern "C" {
        fn GetApplicationEventTarget() -> *mut c_void;
        fn InstallEventHandler(
            target: *mut c_void,
            handler: EventHandlerProc,
            num_types: usize,
            types: *const EventTypeSpec,
            user_data: *mut c_void,
            out_ref: *mut *mut c_void,
        ) -> i32;
        fn RegisterEventHotKey(
            hotkey_code: u32,
            modifiers: u32,
            hotkey_id: EventHotKeyID,
            target: *mut c_void,
            options: u32,
            out_ref: *mut *mut c_void,
        ) -> i32;
        fn UnregisterEventHotKey(hotkey_ref: *mut c_void) -> i32;
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static HANDLER: Mutex<Option<usize>> = Mutex::new(None);
    static HOTKEY: Mutex<Option<usize>> = Mutex::new(None);

    pub fn init(app: AppHandle) {
        let _ = APP.set(app);
    }

    extern "C" fn on_hotkey(_call_ref: *mut c_void, _event: *mut c_void, _user_data: *mut c_void) -> i32 {
        if let Some(app) = APP.get() {
            toggle_main_window(app);
        }
        0
    }

    fn toggle_main_window(app: &AppHandle) {
        let Some(w) = app.get_webview_window("main") else { return };
        let visible = w.is_visible().unwrap_or(false);
        let focused = w.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = w.hide();
        } else {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }

    fn keycode(name: &str) -> Option<u32> {
        let code = match name {
            "KeyA" => 0, "KeyS" => 1, "KeyD" => 2, "KeyF" => 3, "KeyH" => 4,
            "KeyG" => 5, "KeyZ" => 6, "KeyX" => 7, "KeyC" => 8, "KeyV" => 9,
            "KeyB" => 11, "KeyQ" => 12, "KeyW" => 13, "KeyE" => 14, "KeyR" => 15,
            "KeyY" => 16, "KeyT" => 17, "Digit1" => 18, "Digit2" => 19, "Digit3" => 20,
            "Digit4" => 21, "Digit6" => 22, "Digit5" => 23, "Equal" => 24, "Digit9" => 25,
            "Digit7" => 26, "Minus" => 27, "Digit8" => 28, "Digit0" => 29, "BracketRight" => 30,
            "KeyO" => 31, "KeyU" => 32, "BracketLeft" => 33, "KeyI" => 34, "KeyP" => 35,
            "Enter" => 36, "KeyL" => 37, "KeyJ" => 38, "Quote" => 39, "KeyK" => 40,
            "Semicolon" => 41, "Backslash" => 42, "Comma" => 43, "Slash" => 44, "KeyN" => 45,
            "KeyM" => 46, "Period" => 47, "Tab" => 48, "Space" => 49, "Backquote" => 50,
            "Backspace" => 51, "Escape" => 53,
            "F17" => 64, "F18" => 79, "F19" => 80, "F20" => 90,
            "F5" => 96, "F6" => 97, "F7" => 98, "F3" => 99, "F8" => 100,
            "F9" => 101, "F11" => 103, "F13" => 105, "F16" => 106, "F14" => 107,
            "F10" => 109, "F12" => 111, "F15" => 113, "Home" => 115, "PageUp" => 116,
            "Delete" => 117, "F4" => 118, "End" => 119, "F2" => 120, "PageDown" => 121,
            "F1" => 122, "ArrowLeft" => 123, "ArrowRight" => 124, "ArrowDown" => 125,
            "ArrowUp" => 126,
            _ => return None,
        };
        Some(code)
    }

    fn parse_shortcut(shortcut: &str) -> Result<(u32, u32), String> {
        let mut modifiers: u32 = 0;
        let mut code: Option<u32> = None;
        for part in shortcut.split('+').map(|p| p.trim()).filter(|p| !p.is_empty()) {
            match part {
                "Meta" | "Command" | "Cmd" => modifiers |= 0x0100,   // cmdKey
                "Shift" => modifiers |= 0x0200,                     // shiftKey
                "Alt" | "Option" => modifiers |= 0x0800,             // optionKey
                "Ctrl" | "Control" => modifiers |= 0x1000,           // controlKey
                other => {
                    if code.is_some() {
                        return Err(format!("无效的快捷键：{shortcut}"));
                    }
                    code = Some(keycode(other).ok_or_else(|| format!("不支持的按键：{other}"))?);
                }
            }
        }
        if modifiers == 0 {
            return Err("快捷键至少需要 ⌘ / ⌃ / ⌥ 中的一个修饰键".into());
        }
        let code = code.ok_or_else(|| "快捷键缺少主按键".to_string())?;
        Ok((modifiers, code))
    }

    fn install_handler_once() -> Result<(), String> {
        let mut guard = HANDLER.lock().map_err(|e| e.to_string())?;
        if guard.is_some() {
            return Ok(());
        }
        let spec = EventTypeSpec { event_class: 0x6B657962, event_kind: 5 };
        let mut href: *mut c_void = null_mut();
        let status = unsafe {
            InstallEventHandler(
                GetApplicationEventTarget(),
                on_hotkey,
                1,
                &spec,
                null_mut(),
                &mut href,
            )
        };
        if status != 0 || href.is_null() {
            return Err(format!("初始化快捷键监听失败（错误码 {status}）"));
        }
        *guard = Some(href as usize);
        Ok(())
    }

    fn unregister_current() {
        if let Ok(mut guard) = HOTKEY.lock() {
            if let Some(ptr) = guard.take() {
                unsafe { UnregisterEventHotKey(ptr as *mut c_void) };
            }
        }
    }

    pub fn register(enabled: bool, shortcut: &str) -> Result<(), String> {
        unregister_current();
        if !enabled {
            return Ok(());
        }
        let (modifiers, code) = parse_shortcut(shortcut)?;
        install_handler_once()?;
        let mut href: *mut c_void = null_mut();
        let id = EventHotKeyID { signature: 0x43434154, id: 1 }; // 'CCAT'
        let status = unsafe {
            RegisterEventHotKey(
                code,
                modifiers,
                id,
                GetApplicationEventTarget(),
                0,
                &mut href,
            )
        };
        if status != 0 || href.is_null() {
            eprintln!("[hotkey] 注册失败 shortcut={shortcut} status={status}");
            let hint = if status == -9878 { "（可能已被其他应用占用）" } else { "" };
            return Err(format!("注册快捷键失败{hint}，错误码 {status}，请换一个组合键"));
        }
        eprintln!("[hotkey] 已注册全局快捷键 shortcut={shortcut} modifiers={modifiers:#x} keycode={code}");
        if let Ok(mut guard) = HOTKEY.lock() {
            *guard = Some(href as usize);
        }
        Ok(())
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::AppHandle;
    pub fn init(_app: AppHandle) {}
    pub fn register(_enabled: bool, _shortcut: &str) -> Result<(), String> {
        Err("当前系统暂不支持全局快捷键".into())
    }
}

pub fn init(app: AppHandle) {
    imp::init(app);
}

pub fn register(enabled: bool, shortcut: &str) -> Result<(), String> {
    imp::register(enabled, shortcut)
}