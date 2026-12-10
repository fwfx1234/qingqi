//! Tooltip。
//!
//! 走 GPUI 原生 tooltip（`div().tooltip(...)`，`div.rs:538`）：自带 500ms 延迟、
//! 悬停离开自动隐藏，并且绘制在 `deferred` 之后（`window.rs:2055`），
//! 天然在最上层。**不要**自己写绝对定位的 tooltip —— 那正是此前"三层实现、
//! 全部不可见"的来源。

use gpui::{
    AnyView, App, AppContext, IntoElement, ParentElement, Render, SharedString, Styled, Window,
    div, px,
};

use crate::token::{FONT_SMALL, RADIUS_CONTROL};

/// tooltip 的静态内容（12px / popover 底 / 6 圆角）。
pub struct TooltipView {
    text: SharedString,
}

impl Render for TooltipView {
    fn render(&mut self, _window: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
        let t = crate::token::tokens(cx);
        div()
            .px(px(8.0))
            .py(px(4.0))
            .rounded(px(RADIUS_CONTROL))
            .bg(t.popover)
            .border_1()
            .border_color(t.border)
            .shadow_md()
            .text_size(px(FONT_SMALL))
            .text_color(t.foreground)
            .child(self.text.clone())
    }
}

/// 构造给 `div().tooltip(...)` 用的视图。
///
/// ```ignore
/// let text = "设置".to_string();
/// div().map(|mut this| {
///     this.tooltip(move |_, cx| tooltip_view(text.clone(), cx));
///     this
/// })
/// ```
pub fn tooltip_view(text: impl Into<SharedString>, cx: &mut App) -> AnyView {
    let text = text.into();
    cx.new(|_| TooltipView { text }).into()
}

/// 不绑定 hover、直接渲染一条 tooltip（用于自定义浮层里的说明条）。
pub fn tooltip_text(text: impl Into<SharedString>, cx: &App) -> impl IntoElement {
    let t = crate::token::tokens(cx);
    let text = text.into();
    div()
        .px(px(8.0))
        .py(px(4.0))
        .rounded(px(RADIUS_CONTROL))
        .bg(t.popover)
        .border_1()
        .border_color(t.border)
        .shadow_md()
        .text_size(px(FONT_SMALL))
        .text_color(t.foreground)
        .child(text)
}
