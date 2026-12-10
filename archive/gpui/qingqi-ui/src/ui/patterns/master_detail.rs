//! 主从布局（MasterDetail）：左侧列表/导航 + 中间内容 + 右侧详情。
//!
//! 五个插件各自写过一遍同样的骨架（`flex().size_full()` + 固定宽栏 + 分隔线 +
//! `bg_canvas`），宽度和分隔线位置还不一致。这里只提供**容器与栏位**，
//! 每栏放什么由调用方决定。
//!
//! ```ignore
//! master_detail(cx)
//!     .child(pane(px(216.0), cx).child(nav))
//!     .child(pane_flex(cx).child(list))
//!     .child(pane_end(px(340.0), cx).child(detail))
//! ```

use gpui::{App, Pixels, Styled, div, px};

use crate::theme;
use crate::ui;

/// 外层容器：横向铺满、`bg_canvas`、栏间无 gap（靠栏自己的分隔线）。
pub fn master_detail(cx: &App) -> gpui::Div {
    div()
        .size_full()
        .flex()
        .bg(ui::bg_canvas(cx))
        .text_color(ui::text_primary(cx))
}

/// 固定宽度栏，右侧一条分隔线（导航 / 列表）。
pub fn pane(width: Pixels, cx: &App) -> gpui::Div {
    div()
        .w(width)
        .h_full()
        .flex_none()
        .flex()
        .flex_col()
        .min_h(px(0.0))
        .bg(ui::bg_surface(cx))
        .border_r_1()
        .border_color(ui::border_light(cx))
}

/// 固定宽度栏，左侧一条分隔线（右侧详情）。
pub fn pane_end(width: Pixels, cx: &App) -> gpui::Div {
    div()
        .w(width)
        .h_full()
        .flex_none()
        .flex()
        .flex_col()
        .min_h(px(0.0))
        .bg(ui::bg_surface(cx))
        .border_l_1()
        .border_color(ui::border_light(cx))
}

/// 弹性栏（中间内容区），带统一内边距。
pub fn pane_flex(cx: &App) -> gpui::Div {
    div()
        .flex_1()
        .min_w(px(0.0))
        .h_full()
        .flex()
        .flex_col()
        .p(theme::space_3())
        .bg(ui::bg_canvas(cx))
}
