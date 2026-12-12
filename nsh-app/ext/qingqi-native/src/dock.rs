//! macOS Dock 图标开关 + 应用激活。
//!
//! nsh 没有暴露 `NSApplication.setActivationPolicy`，所以这里直接调 AppKit：
//! `Regular` 显示 Dock 图标，`Accessory` 隐藏图标但保留菜单栏状态项与热键唤起。
//! 与旧版归档实现 `qingqi_platform::macos::{hide_dock_icon, activate_frontmost}` 同一套机制。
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
        NSRunningApplication, NSWindow, NSWindowCollectionBehavior,
    };

    /// 把应用切到前台并强制激活。
    /// 用 `NSRunningApplication.activateWithOptions` 对齐旧版 `activate_frontmost`：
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

    /// 给「全局入口」窗口补上「加入其他 App 全屏 Space」的集合行为。
    ///
    /// 只处理已经带 `CanJoinAllSpaces` 的窗口 —— 也就是 nsh `workspaces="all"`
    /// 的窗口（启动器、剪贴板；插件只有在清单里声明 `window.overFullscreen: true`
    /// 才会用 `workspaces="all"`）。普通插件窗口是 `workspaces="current"`，
    /// nsh 会给它们 `FullScreenPrimary`，这是 Apple 文档里「退出其他 App 全屏
    /// Space」的标志；这里必须跳过它们，不能再把 `FullScreenPrimary` 清掉。
    ///
    /// nsh 的 `workspaces="all"` 只设置 `CanJoinAllSpaces | FullScreenAuxiliary`，
    /// 这两个标志能让新窗口进入当前全屏 Space，但对已存在/重新 show 的窗口不够稳。
    /// macOS 13 起提供 `CanJoinAllApplications`，才是让浮动窗口持续加入其他应用
    /// 全屏 Space 与 Stage Manager 的正确标志。
    ///
    /// 注意三个 Stage Manager 标志 `Primary` / `Auxiliary` / `CanJoinAllApplications`
    /// 互斥，必须先清掉前两个再加。
    pub fn enable_fullscreen_join() {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let app = NSApplication::sharedApplication(mtm);
        for window in app.windows() {
            let window: &NSWindow = &window;
            let mut behavior = window.collectionBehavior();
            // 普通插件窗口不参与：它们的 FullScreenPrimary 是「不进别人全屏」的开关。
            if !behavior.contains(NSWindowCollectionBehavior::CanJoinAllSpaces) {
                continue;
            }
            // 清掉 FullScreenPrimary（若有）与 Stage Manager 的 Primary/Auxiliary，
            // 再补 CanJoinAllSpaces / FullScreenAuxiliary / CanJoinAllApplications。
            behavior &= !NSWindowCollectionBehavior::FullScreenPrimary;
            behavior |= NSWindowCollectionBehavior::CanJoinAllSpaces;
            behavior |= NSWindowCollectionBehavior::FullScreenAuxiliary;
            if objc2::available!(macos = 13.0) {
                behavior &= !(NSWindowCollectionBehavior::Primary
                    | NSWindowCollectionBehavior::Auxiliary);
                behavior |= NSWindowCollectionBehavior::CanJoinAllApplications;
            }
            window.setCollectionBehavior(behavior);
        }
    }
}

/// 把应用切到前台（任意线程可调用）。热键唤起启动器 / 剪贴板时需要它。
///
/// 关键是**同步**：JS 线程里 `win.show()` 之后紧跟 `Dock.activate()` 与 `win.focus()`，
/// 若这里用异步派发，`activateWithOptions` 会排到 focus() 之后才执行；窗口虽已由 show()
/// 的 `orderFrontRegardless` 进入全屏 App 所在的 Space，但键盘还留在原 App，热键体验
/// 仍像没唤起。同步等待激活完成后再返回，focus() 才能在「已激活」时拿到键盘焦点。
pub fn activate() {
    #[cfg(target_os = "macos")]
    {
        if objc2::MainThreadMarker::new().is_some() {
            imp::activate();
        } else {
            main_thread::run_sync(imp::activate);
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

/// 给「所有 Space」的全局入口窗口补上「加入其他 App 全屏 Space」的集合行为
/// （任意线程可调用）。普通插件窗口（`workspaces="current"`）会被跳过。
/// 必须在窗口创建之后、首次唤起之前调用一次；之后新开的入口窗口也要再补。
/// 详见 `imp::enable_fullscreen_join` 的注释。与 `activate()` 一样同步执行：
/// 热键唤起时要在紧随其后的 `win.show()` 之前把集合行为设置到位。
pub fn enable_fullscreen_join() {
    #[cfg(target_os = "macos")]
    {
        if objc2::MainThreadMarker::new().is_some() {
            imp::enable_fullscreen_join();
        } else {
            main_thread::run_sync(imp::enable_fullscreen_join);
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
    }
}
