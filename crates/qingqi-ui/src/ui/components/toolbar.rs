//! 工具条（Toolbar）：标题 + 计数 + 右侧动作组。
//!
//! 收敛自 download-manager 的 `header_bar`、http-capture 的 `h54` 自绘 header、
//! ssh 的文件栏。带计数时统一用「标题 + 弱化的（N）」而不是各处自己拼括号。

use gpui::{AnyElement, App, ParentElement, SharedString, Styled, div, px};

use crate::theme;
use crate::ui;

/// 高度与插件外壳标题栏一致，避免"两层标题"高低不齐。
pub const TOOLBAR_HEIGHT: f32 = 38.0;

/// 标题 + 可选计数 + 右侧动作。
pub fn toolbar(
    title: impl Into<SharedString>,
    count: Option<usize>,
    actions: Vec<AnyElement>,
    cx: &App,
) -> gpui::Div {
    let mut bar = div()
        .w_full()
        .h(px(TOOLBAR_HEIGHT))
        .flex_none()
        .flex()
        .items_center()
        .gap(theme::space_2())
        .child(
            div()
                .text_size(theme::font_size_body())
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .text_color(ui::text_primary(cx))
                .child(title.into()),
        );

    if let Some(count) = count {
        bar = bar.child(
            div()
                .text_size(theme::font_size_caption())
                .text_color(ui::text_tertiary(cx))
                .child(format!("({count})")),
        );
    }

    bar = bar.child(div().flex_1());
    for action in actions {
        bar = bar.child(action);
    }
    bar
}

/// 只要右侧动作、不要标题（如表格上方的小工具条）。
pub fn toolbar_actions(actions: Vec<AnyElement>) -> gpui::Div {
    let mut bar = div()
        .w_full()
        .h(px(TOOLBAR_HEIGHT))
        .flex_none()
        .flex()
        .items_center()
        .justify_end()
        .gap(theme::space_2());
    for action in actions {
        bar = bar.child(action);
    }
    bar
}
