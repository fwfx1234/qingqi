//! 分段控件（Segmented）：2–4 段的互斥单选，文字式或胶囊式。
//!
//! 收敛了 7 处各写一遍的"一排 div + 选中高亮"：system-settings 的
//! `mode_segment/seg_button`、tray 的两组分段、clipboard 的文字 tab、
//! json-parser 的 `mode_pill`、qr-code 的 `mode_tab`、gpui-demo 的本地 `TabBar`。
//!
//! 与 [`TabBar`](crate::components::tab::TabBar) 的分工：`TabBar` 是页面级导航
//! （带下划线指示条），`Segmented` 是**同一表单内的选项切换**（无指示条、紧凑）。

use gpui::prelude::FluentBuilder as _;

use std::rc::Rc;

use gpui::{
    App, ElementId, InteractiveElement, IntoElement, ParentElement, RenderOnce, SharedString,
    StatefulInteractiveElement, Styled, Window, div, px,
};

use crate::theme;
use crate::ui;

type ChangeHandler = Rc<dyn Fn(usize, &mut Window, &mut App)>;

/// 一段。
#[derive(Clone)]
pub struct SegItem {
    pub id: SharedString,
    pub label: SharedString,
}

impl SegItem {
    pub fn new(id: impl Into<SharedString>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
        }
    }
}

/// 视觉变体。
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum SegmentedVariant {
    /// 文字 + 选中项浅底（默认）。
    #[default]
    Text,
    /// 每个选项都是一颗胶囊，选中项实底。
    Pill,
}

#[derive(IntoElement)]
pub struct Segmented {
    id: ElementId,
    items: Vec<SegItem>,
    selected: usize,
    variant: SegmentedVariant,
    on_change: Option<ChangeHandler>,
}

impl Segmented {
    pub fn new(id: impl Into<ElementId>) -> Self {
        Self {
            id: id.into(),
            items: Vec::new(),
            selected: 0,
            variant: SegmentedVariant::Text,
            on_change: None,
        }
    }

    pub fn items(mut self, items: impl IntoIterator<Item = SegItem>) -> Self {
        self.items = items.into_iter().collect();
        self
    }

    pub fn selected(mut self, index: usize) -> Self {
        self.selected = index;
        self
    }

    pub fn variant(mut self, variant: SegmentedVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn on_change(mut self, f: impl Fn(usize, &mut Window, &mut App) + 'static) -> Self {
        self.on_change = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for Segmented {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let t = crate::token::tokens(cx);
        let variant = self.variant;
        let selected = self.selected;
        let handler = self.on_change;

        let mut row = div()
            .id(self.id)
            .flex()
            .items_center()
            .gap(px(2.0))
            .p(px(2.0))
            .rounded(theme::radius_sm())
            .bg(ui::bg_subtle(cx))
            .border_1()
            .border_color(ui::border_light(cx));

        for (index, item) in self.items.into_iter().enumerate() {
            let is_selected = index == selected;
            let (bg, fg) = if is_selected {
                (t.surface, t.foreground)
            } else {
                let clear = gpui::Hsla {
                    a: 0.0,
                    ..t.surface
                };
                (clear, t.muted_foreground)
            };

            let mut seg = div()
                .id(("segmented-item", index))
                .h(px(22.0))
                .px(px(10.0))
                .flex()
                .items_center()
                .justify_center()
                .cursor_pointer()
                .rounded(theme::radius_xs())
                .text_size(theme::font_size_caption())
                .when(is_selected, |this| {
                    this.font_weight(gpui::FontWeight::MEDIUM)
                })
                .bg(bg)
                .text_color(fg)
                .when(variant == SegmentedVariant::Text && is_selected, |this| {
                    this.shadow_sm()
                })
                .child(item.label);

            if let Some(handler) = handler.clone() {
                seg = seg.on_click(move |_, window, cx| handler(index, window, cx));
            }
            row = row.child(seg);
        }
        row
    }
}

/// 便捷构造：`segmented(id, ["全部", "启用"], 0, cx)` 那种极简用法仍需显式 id。
pub fn segmented(id: impl Into<ElementId>) -> Segmented {
    Segmented::new(id)
}
