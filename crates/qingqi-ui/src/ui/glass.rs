//! macOS 毛玻璃公共组件
//!
//! 提供统一的玻璃风格 API，用于实现 macOS 毛玻璃效果。
//! 这些函数返回 Hsla 颜色值，可直接用于 gpui 的 bg、border 等方法。
//!
//! 真实的模糊由 `qingqi-platform::vibrancy` 挂的 `NSVisualEffectView` 提供，
//! 这里只负责叠在模糊之上的「玻璃色」。因此 alpha 可以很薄；当宿主报告系统
//! 毛玻璃不可用时（[`set_vibrancy_available`]），会自动回退到更厚的底色，
//! 避免出现「透明到文字不可读」。

use std::sync::atomic::{AtomicBool, Ordering};

use crate::theme;
use crate::token::tokens;
use gpui::{App, BoxShadow, Hsla, hsla, point, px};

/// 系统毛玻璃是否可用。默认 true；由宿主在窗口创建后同步真实结果。
static VIBRANCY_AVAILABLE: AtomicBool = AtomicBool::new(true);

/// 由宿主在窗口创建后调用：`false` 时玻璃层退化为接近不透明的底色。
pub fn set_vibrancy_available(available: bool) {
    VIBRANCY_AVAILABLE.store(available, Ordering::Relaxed);
}

/// 系统毛玻璃当前是否可用。
pub fn vibrancy_available() -> bool {
    VIBRANCY_AVAILABLE.load(Ordering::Relaxed)
}

/// 玻璃色的最终 alpha：模糊可用时用薄值，不可用时至少回退到 `fallback`。
fn alpha(requested: f32, fallback: f32) -> f32 {
    if vibrancy_available() {
        requested
    } else {
        requested.max(fallback)
    }
}

/// 主面板背景色
pub fn bg(cx: &App) -> Hsla {
    let t = tokens(cx);
    let a = alpha(if t.is_dark() { 0.26 } else { 0.60 }, 0.90);
    theme::rgba_with_alpha(t.list.into(), a)
}

/// 面板边框色
pub fn border(cx: &App) -> Hsla {
    let t = tokens(cx);
    theme::rgba_with_alpha(t.border.into(), if t.is_dark() { 0.28 } else { 0.24 })
}

/// 双层阴影效果
pub fn shadow() -> Vec<BoxShadow> {
    vec![
        BoxShadow {
            color: hsla(0.0, 0.0, 0.0, 0.10),
            offset: point(px(0.0), px(18.0)),
            blur_radius: px(42.0),
            spread_radius: px(-18.0),
        },
        BoxShadow {
            color: hsla(0.0, 0.0, 0.0, 0.06),
            offset: point(px(0.0), px(4.0)),
            blur_radius: px(14.0),
            spread_radius: px(0.0),
        },
    ]
}

/// 分割线颜色
pub fn divider(cx: &App) -> Hsla {
    let t = tokens(cx);
    theme::rgba_with_alpha(t.border.into(), if t.is_dark() { 0.20 } else { 0.16 })
}

/// 悬停背景色
pub fn hover_bg(cx: &App) -> Hsla {
    if tokens(cx).is_dark() {
        hsla(0.0, 0.0, 1.0, 0.055)
    } else {
        hsla(0.0, 0.0, 0.88, 0.34)
    }
}

/// 子面板背景色
pub fn panel(cx: &App) -> Hsla {
    let t = tokens(cx);
    let a = alpha(if t.is_dark() { 0.46 } else { 0.56 }, 0.90);
    theme::rgba_with_alpha(t.popover.into(), a)
}

/// 凹陷区域背景色（如编辑器、响应内容区）
pub fn inset(cx: &App) -> Hsla {
    let t = tokens(cx);
    let a = alpha(if t.is_dark() { 0.20 } else { 0.40 }, 0.85);
    theme::rgba_with_alpha(t.list.into(), a)
}

/// 侧栏背景色（macOS Source List 区域）
/// 玻璃上的主文本（白 94%）。
pub fn text_primary() -> Hsla {
    gpui::hsla(215.0 / 360.0, 0.20, 0.14, 0.94)
}

/// 玻璃上的次级文本。
pub fn text_secondary() -> Hsla {
    gpui::hsla(215.0 / 360.0, 0.12, 0.36, 0.76)
}

/// 玻璃上的弱化文本。
pub fn text_muted() -> Hsla {
    gpui::hsla(215.0 / 360.0, 0.10, 0.45, 0.62)
}

/// 玻璃上的 LIVE 徽标底色。
pub fn live_bg() -> Hsla {
    gpui::hsla(210.0 / 360.0, 0.80, 0.60, 0.16)
}

/// 玻璃上的 LIVE 呼吸点。
pub fn live_dot() -> Hsla {
    gpui::hsla(148.0 / 360.0, 0.74, 0.56, 0.92)
}

/// 玻璃内的子卡片底色。
pub fn card_bg() -> Hsla {
    gpui::hsla(0.0, 0.0, 1.0, 0.08)
}

/// 玻璃内的子卡片描边。
pub fn card_border() -> Hsla {
    gpui::hsla(0.0, 0.0, 1.0, 0.12)
}

/// 玻璃内的圆形图标底。
pub fn icon_bg() -> Hsla {
    gpui::hsla(0.0, 0.0, 1.0, 0.16)
}

pub fn sidebar(cx: &App) -> Hsla {
    let t = tokens(cx);
    let a = alpha(if t.is_dark() { 0.36 } else { 0.64 }, 0.92);
    theme::rgba_with_alpha(t.sidebar.into(), a)
}

/// 工具栏/标签栏背景色
pub fn bar(cx: &App) -> Hsla {
    let t = tokens(cx);
    let a = alpha(if t.is_dark() { 0.22 } else { 0.52 }, 0.88);
    theme::rgba_with_alpha(t.list.into(), a)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alpha_falls_back_when_vibrancy_unavailable() {
        // 单测里默认可用，先确认薄值生效。
        assert_eq!(alpha(0.20, 0.90), 0.20);
        set_vibrancy_available(false);
        assert_eq!(alpha(0.20, 0.90), 0.90);
        assert_eq!(alpha(0.95, 0.90), 0.95);
        set_vibrancy_available(true);
        assert!(vibrancy_available());
    }
}
