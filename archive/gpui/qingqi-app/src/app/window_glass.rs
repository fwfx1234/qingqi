//! 玻璃窗口的公共外观常量与接线助手。
//!
//! macOS 上毛玻璃由 [`qingqi_platform::vibrancy`] 自己挂 `NSVisualEffectView`，
//! 因此 GPUI 这边只需要「非不透明」的外观；其它平台继续用 GPUI 原生的
//! `Blurred`（Windows 上对应 DWM Acrylic），行为保持不变。

use gpui::{Window, WindowBackgroundAppearance};
use qingqi_platform::vibrancy::{self, VibrancyStyle};
use qingqi_ui::ui::glass;

/// 玻璃窗口交给 GPUI 的背景外观。
#[cfg(target_os = "macos")]
pub const GLASS_BACKGROUND: WindowBackgroundAppearance = WindowBackgroundAppearance::Transparent;

/// 玻璃窗口交给 GPUI 的背景外观。
#[cfg(not(target_os = "macos"))]
pub const GLASS_BACKGROUND: WindowBackgroundAppearance = WindowBackgroundAppearance::Blurred;

/// 给窗口挂上毛玻璃背景，并同步 [`glass`] 的兜底开关。
///
/// 必须在 `cx.open_window` 的 build 闭包里、首帧绘制之前调用：此时 contentView 已就绪，
/// 背景视图会落在渲染层之下且不会闪一帧透明。
pub fn attach(window: &Window, style: VibrancyStyle) {
    // 对照开关：`QINGQI_GLASS=off` 时完全不挂系统模糊，玻璃色退回厚底色。
    // 用于排查「模糊没出现」到底来自系统还是我们的代码。
    if std::env::var("QINGQI_GLASS").is_ok_and(|value| value.eq_ignore_ascii_case("off")) {
        glass::set_vibrancy_available(false);
        return;
    }

    let outcome = vibrancy::apply(window, style);
    let available = !cfg!(target_os = "macos") || outcome.is_active();
    if !available {
        tracing::warn!(
            ?outcome,
            "native vibrancy unavailable, falling back to opaque glass tint"
        );
    }
    glass::set_vibrancy_available(available);
}
