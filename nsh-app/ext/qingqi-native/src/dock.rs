//! macOS Dock 图标开关 + 应用激活。
//!
//! nsh 没有暴露 `NSApplication.setActivationPolicy`，所以这里直接调 AppKit：
//! `Regular` 显示 Dock 图标，`Accessory` 隐藏图标但保留菜单栏状态项与热键唤起。
//! 与 GPUI 归档版 `qingqi_platform::macos::{hide_dock_icon, activate_frontmost}` 同一套机制。
//!
//! 为什么热键唤起还要自己激活：nsh 的 `Window.focus()` 内部用
//! `NSApplication.activateIgnoringOtherApps(true)`，该 API 在 macOS 14+ 已废弃且
//! 「will have no effect」——当另一个 App（尤其是全屏 App）占着前台时抢不过来。
//! `NSRunningApplication.activateWithOptions(...)` 才是 macOS 14+ 响应热键主动激活的正路。
//!
//! 窗口「显示在所有工作空间」由 nsh 的 `workspaces="all"` 负责（自动带
//! `CanJoinAllSpaces | FullScreenAuxiliary`），这里不重复设置。
//! 非 macOS 平台是空实现，保证 TS 契约一致。

use crate::menubar::main_thread;

#[cfg(target_os = "macos")]
mod imp {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{
        NSApplication, NSApplicationActivationOptions, NSApplicationActivationPolicy,
        NSRunningApplication,
    };

    /// 把应用切到前台并强制激活。
    /// 用 `NSRunningApplication.activateWithOptions` 对齐 GPUI 版 `activate_frontmost`：
    /// nsh 的 `focus()` 用的 `NSApplication.activateIgnoringOtherApps` 在 macOS 14+ 失效，
    /// 全屏 App 占着前台时启动器 / 剪贴板窗口会被压在下面、拿不到键盘焦点。
    pub fn activate() {
        let Some(_mtm) = MainThreadMarker::new() else {
            return;
        };
        let app = NSRunningApplication::currentApplication();
        #[allow(deprecated)]
        let options = NSApplicationActivationOptions::ActivateAllWindows
            | NSApplicationActivationOptions::ActivateIgnoringOtherApps;
        let _ = app.activateWithOptions(options);
    }

    /// 设置 Dock 图标是否显示；只能在主线程调用。
    pub fn set_icon_visible(visible: bool) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let app = NSApplication::sharedApplication(mtm);
        let policy = if visible {
            NSApplicationActivationPolicy::Regular
        } else {
            NSApplicationActivationPolicy::Accessory
        };
        // 系统拒绝时保持现状：下次偏好变化还会再试，不影响启动。
        let _ = app.setActivationPolicy(policy);
    }
}

/// 把应用切到前台（任意线程可调用）。热键唤起启动器 / 剪贴板时需要它。
pub fn activate() {
    #[cfg(target_os = "macos")]
    {
        if objc2::MainThreadMarker::new().is_some() {
            imp::activate();
        } else {
            main_thread::run(imp::activate);
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
    }
}

/// 设置 macOS Dock 图标是否显示（任意线程可调用）。
/// @param visible true 显示，false 隐藏。
pub fn set_icon_visible(visible: bool) {
    #[cfg(target_os = "macos")]
    {
        if objc2::MainThreadMarker::new().is_some() {
            imp::set_icon_visible(visible);
        } else {
            main_thread::run(move || imp::set_icon_visible(visible));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = visible;
    }
}
