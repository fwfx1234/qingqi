//! 可点击的胶囊标签（Chip）：筛选条、分类切换、状态过滤。
//!
//! 与 [`Tag`](super::widgets::Tag) 的分工：`Tag` 是**只读**的状态标记（带语义色），
//! `Chip` 是**可点**的过滤项（选中态用 accent 表达），且可选一个状态圆点。
//!
//! 收敛自 quick-launch `view/chips.rs` 的 `kind_chip/subtle_chip/status_chip`、
//! http-capture 的方法/错误/HTTPS 三组过滤 chip。

use gpui::prelude::FluentBuilder as _;

use std::rc::Rc;

use gpui::{
    App, ClickEvent, ElementId, Hsla, InteractiveElement, IntoElement, ParentElement, RenderOnce,
    SharedString, StatefulInteractiveElement, Styled, Window, div, px,
};

use crate::theme;
use crate::ui;

type ClickHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

#[derive(IntoElement)]
pub struct Chip {
    id: ElementId,
    label: SharedString,
    selected: bool,
    disabled: bool,
    dot: Option<Hsla>,
    on_click: Option<ClickHandler>,
}

impl Chip {
    pub fn new(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            selected: false,
            disabled: false,
            dot: None,
            on_click: None,
        }
    }

    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = selected;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// 标签左侧的状态圆点（如运行中 / 失败）。
    pub fn dot(mut self, color: Hsla) -> Self {
        self.dot = Some(color);
        self
    }

    pub fn on_click(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for Chip {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = crate::token::tokens(cx);
        let (bg, fg, border) = if self.disabled {
            (t.surface, t.foreground_disabled, t.border)
        } else if self.selected {
            (
                gpui::Hsla {
                    a: 0.12,
                    ..t.accent
                },
                t.accent,
                gpui::Hsla {
                    a: 0.35,
                    ..t.accent
                },
            )
        } else {
            (
                ui::bg_subtle(cx),
                ui::text_secondary(cx),
                ui::border_light(cx),
            )
        };

        let mut chip = div()
            .id(self.id)
            .h(px(24.0))
            .px(px(10.0))
            .flex_none()
            .rounded(theme::radius_sm())
            .bg(bg)
            .border_1()
            .border_color(border)
            .flex()
            .items_center()
            .gap(px(5.0))
            .text_size(theme::font_size_caption())
            .text_color(fg)
            .when(!self.disabled, |this| this.cursor_pointer());

        if let Some(dot) = self.dot {
            chip = chip.child(div().size(px(6.0)).flex_none().rounded_full().bg(dot));
        }
        chip = chip.child(self.label);

        if let Some(handler) = self.on_click
            && !self.disabled
        {
            chip = chip.on_click(move |event, window, cx| handler(event, window, cx));
        }
        chip
    }
}
