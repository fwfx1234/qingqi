//! 键位提示（Kbd）：把 `⌘K` / `Esc` 这类键帽统一成一种样子。
//!
//! 之前各插件要么直接写一段文本，要么手搓 `div().px().rounded()`，字号/高度/底色
//! 全不一致。这里只做一件事：给定字符串，画出标准键帽。

use gpui::prelude::FluentBuilder as _;

use gpui::{App, IntoElement, ParentElement, RenderOnce, SharedString, Styled, Window, div, px};

use crate::theme;
use crate::ui;

/// 键帽。
#[derive(IntoElement)]
pub struct Kbd {
    keys: SharedString,
    wide: bool,
}

impl Kbd {
    pub fn new(keys: impl Into<SharedString>) -> Self {
        Self {
            keys: keys.into(),
            wide: false,
        }
    }

    /// 给 `⌘ + Shift + P` 这类长组合留出更多横向空间。
    pub fn wide(mut self) -> Self {
        self.wide = true;
        self
    }
}

impl RenderOnce for Kbd {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        div()
            .h(px(18.0))
            .min_w(px(18.0))
            .when(self.wide, |this| this.px(px(6.0)))
            .when(!self.wide, |this| this.px(px(4.0)))
            .rounded(theme::radius_xs())
            .bg(ui::bg_subtle(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .flex()
            .items_center()
            .justify_center()
            .text_size(theme::font_size_caption())
            .text_color(ui::text_secondary(cx))
            .child(self.keys)
    }
}

/// 便捷构造：`kbd("⌘K")`。
pub fn kbd(keys: impl Into<SharedString>) -> Kbd {
    Kbd::new(keys)
}
