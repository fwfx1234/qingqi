//! Root view — 窗口根容器。
//!
//! 弹层不再通过 Root 的全局状态渲染（旧实现全是空函数体），
//! 而是由各窗口在自己的 `render` 里挂 [`crate::layer::layer_host`]。
//! 这个类型只负责背景色、字体与 key context。

use super::theme::ActiveTheme;
use gpui::{AnyView, Context, Hsla, IntoElement, Render, Window, div, prelude::*};

/// Root view that wraps the application content.
pub struct Root {
    view: AnyView,
    /// Override for the root background color. When `None`, uses the theme's
    /// default background. Set to a fully transparent color to let the OS
    /// window blur (frosted glass) show through.
    background: Option<Hsla>,
}

impl Root {
    pub fn new(view: impl Into<AnyView>, _window: &Window, _cx: &mut Context<Self>) -> Self {
        Self {
            view: view.into(),
            background: None,
        }
    }
    pub fn view(&self) -> &AnyView {
        &self.view
    }

    /// Set the root background color. Pass `None` to fall back to the theme
    /// default; pass `Some(Hsla::transparent_black())` (or `gpui::transparent()`
    /// / `Hsla { a: 0.0, .. }`) to make the background transparent so the
    /// window's native blur shows through.
    pub fn set_background(&mut self, color: impl Into<Option<Hsla>>) {
        self.background = color.into();
    }
}

impl Render for Root {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let bg = self.background.unwrap_or_else(|| cx.theme().background());
        div()
            .id("root")
            .key_context("Root")
            .relative()
            .size_full()
            .bg(bg)
            .text_color(cx.theme().foreground())
            .font_family(".SystemUIFont")
            .child(self.view.clone())
    }
}
