//! 通用三态（设计稿 26 / README §5b）——空态 / 加载态 / 错误态。
//!
//! 结构固定四件套：图标 32 → 标题 15 → 副文案 12（≤2 行）→ 最多一个主操作。
//! 13 个插件共用一套，不要自发明空态。
//!
//! - 空态：`empty_state`（本模块覆写了图标尺寸与字号）
//! - 加载态：骨架屏，不用居中 spinner（避免布局跳动）
//! - 错误态：`error_state` + 主操作 `重试`

use gpui::{
    App, InteractiveElement, IntoElement, ParentElement, SharedString, StatefulInteractiveElement,
    Styled, div, px,
};

use crate::{theme, ui};

/// 三态共用的主操作按钮（青瓷实心 / 幽灵描边）。
///
/// 调用方拿到 `Div` 后再补 `.id(..).on_click(..)` 挂行为。
pub fn state_action_button(label: impl Into<SharedString>, primary: bool, cx: &App) -> gpui::Div {
    let label = label.into();
    let base = div()
        .h(px(32.0))
        .px(px(16.0))
        .rounded(theme::radius_md())
        .flex()
        .items_center()
        .justify_center()
        .text_size(theme::font_size_body())
        .cursor_pointer();
    if primary {
        base.bg(ui::accent_color(
            qingqi_plugin::plugin_spec::PluginAccent::Cyan,
        ))
        .text_color(ui::white())
    } else {
        base.bg(ui::bg_surface(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .text_color(ui::text_primary(cx))
            .hover(|s| s.bg(ui::row_hover(cx)))
    }
    .child(label)
}

/// 加载态骨架条（设计稿：三条圆角灰条，宽度递减）。
fn skeleton_line(width: f32, cx: &App) -> impl IntoElement {
    div()
        .h(px(10.0))
        .w(px(width))
        .rounded_full()
        .bg(ui::border_light(cx))
}

/// 加载态：骨架屏 + 底部说明小字。
pub fn loading_state(hint: impl Into<SharedString>, cx: &App) -> impl IntoElement {
    let hint = hint.into();
    div()
        .w_full()
        .h_full()
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap(px(18.0))
        .child(
            div()
                .flex()
                .flex_col()
                .gap(px(10.0))
                .child(skeleton_line(220.0, cx))
                .child(skeleton_line(186.0, cx))
                .child(skeleton_line(134.0, cx)),
        )
        .child(
            div()
                .text_size(px(12.0))
                .text_color(ui::text_tertiary(cx))
                .child(hint),
        )
}

/// 错误态：danger 圆底感叹号图标 32 → 标题 15「加载失败」→ 一行原因 → 主操作「重试」。
pub fn error_state(
    reason: impl Into<SharedString>,
    on_retry: impl Fn(&gpui::ClickEvent, &mut gpui::Window, &mut gpui::App) + 'static,
    cx: &App,
) -> gpui::AnyElement {
    let reason = reason.into();
    div()
        .w_full()
        .h_full()
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap(px(12.0))
        .child(error_icon(cx))
        .child(
            div()
                .text_size(theme::font_size_heading())
                .font_weight(gpui::FontWeight::MEDIUM)
                .text_color(ui::text_primary(cx))
                .child("加载失败"),
        )
        .child(
            div()
                .max_w(px(420.0))
                .text_size(px(12.0))
                .text_color(ui::text_secondary(cx))
                .child(reason),
        )
        .child(
            state_action_button("重试", false, cx)
                .id("states-error-retry")
                .on_click(on_retry),
        )
        .into_any_element()
}

/// 错误态圆形感叹号图标（danger 8% 底 + danger 描边叹号）。
pub fn error_icon(cx: &App) -> impl IntoElement {
    let danger = ui::danger(cx);
    div()
        .size(px(32.0))
        .rounded_full()
        .bg(crate::theme::rgba_with_alpha(
            gpui::Rgba::from(danger),
            0.08,
        ))
        .flex()
        .items_center()
        .justify_center()
        .child(
            div()
                .text_size(px(15.0))
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .text_color(danger)
                .child("!"),
        )
}
