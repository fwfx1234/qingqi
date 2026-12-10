//! 表单行（FormRow）：固定标签宽 + 控件，用于 Sheet / Modal 内的纵向表单。
//!
//! 与 [`settings_row`](super::settings::settings_row) 的分工：
//! - `settings_row`：标签自适应宽度、带副标题描述、行间有分隔线 —— 用于**设置页**；
//! - `form_row`：标签固定 112，控件在右，无分隔线 —— 用于**弹层里的表单**（字段多、
//!   需要纵向对齐扫读）。
//!
//! 收敛自 download-manager `view.rs` 的 `settings_field`、ssh `profile_editor.rs` 的
//! 字段行、clipboard `settings.rs` 的两份 `settings_*_row`。

use gpui::{App, IntoElement, ParentElement, SharedString, Styled, div, px};

use crate::theme;
use crate::ui;

/// 标签列宽度。
pub const LABEL_WIDTH: f32 = 112.0;

/// 标签 + 控件。
pub fn form_row(
    label: impl Into<SharedString>,
    control: impl IntoElement,
    cx: &App,
) -> impl IntoElement {
    row_shell(cx)
        .child(
            div()
                .w(px(LABEL_WIDTH))
                .flex_none()
                .text_size(theme::font_size_body())
                .text_color(ui::text_secondary(cx))
                .child(label.into()),
        )
        .child(div().flex_1().min_w(px(0.0)).child(control))
}

/// 标签 + 控件 + 下方 11px 说明。
pub fn form_row_hint(
    label: impl Into<SharedString>,
    hint: impl Into<SharedString>,
    control: impl IntoElement,
    cx: &App,
) -> impl IntoElement {
    row_shell(cx)
        .items_start()
        .child(
            div()
                .w(px(LABEL_WIDTH))
                .flex_none()
                .pt(px(6.0))
                .text_size(theme::font_size_body())
                .text_color(ui::text_secondary(cx))
                .child(label.into()),
        )
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .flex()
                .flex_col()
                .gap(px(4.0))
                .child(control)
                .child(
                    div()
                        .text_size(theme::font_size_caption())
                        .text_color(ui::text_tertiary(cx))
                        .child(hint.into()),
                ),
        )
}

fn row_shell(cx: &App) -> gpui::Div {
    div()
        .w_full()
        .min_h(px(32.0))
        .py(theme::space_1())
        .flex()
        .items_center()
        .gap(theme::space_3())
        .text_color(ui::text_primary(cx))
}
