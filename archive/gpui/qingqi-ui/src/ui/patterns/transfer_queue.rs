//! 传输队列（TransferQueue）：底部可折叠的"进行中 / 已完成 / 失败"计数条 + 记录列表。
//!
//! ssh 插件写过一遍（`transfer_panel.rs`），download-manager 又写了一遍
//! （任务列表 + 底部汇总）。两处的行高、折叠箭头文案、空列表提示都不一致。
//! 这里只统一**外壳**：计数条与展开区，行内容由调用方给。
//!
//! ```ignore
//! transfer_queue(
//!     "ssh-transfer-queue",
//!     TransferSummary { active: 1, done: 3, failed: 0 },
//!     expanded,
//!     move |_, _, cx| view.toggle_transfer_panel(cx),
//!     rows,
//!     cx,
//! )
//! ```

use std::rc::Rc;

use gpui::InteractiveElement as _;
use gpui::StatefulInteractiveElement as _;
use gpui::prelude::FluentBuilder as _;

use gpui::{
    AnyElement, App, ClickEvent, Div, IntoElement, ParentElement, SharedString, Stateful, Styled,
    Window, div, px,
};

use crate::theme;
use crate::ui;

/// 计数条高度。
pub const QUEUE_BAR_HEIGHT: f32 = 36.0;
/// 展开后的列表高度。
pub const QUEUE_LIST_HEIGHT: f32 = 200.0;

type ToggleHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// 传输计数。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TransferSummary {
    pub active: usize,
    pub done: usize,
    pub failed: usize,
}

impl TransferSummary {
    pub fn new(active: usize, done: usize, failed: usize) -> Self {
        Self {
            active,
            done,
            failed,
        }
    }

    /// 一条记录都没有。
    pub fn is_empty(&self) -> bool {
        self.active == 0 && self.done == 0 && self.failed == 0
    }

    /// 计数条文案（`传输记录 (1 进行中, 3 已完成, 0 失败)`）。
    pub fn label(&self) -> SharedString {
        if self.is_empty() {
            return "传输记录".into();
        }
        format!(
            "传输记录 ({} 进行中, {} 已完成, {} 失败)",
            self.active, self.done, self.failed
        )
        .into()
    }

    /// 有失败时计数条整体染 danger，提醒用户展开看一眼。
    fn has_failure(&self) -> bool {
        self.failed > 0
    }
}

/// 底部传输队列。
pub fn transfer_queue(
    id: impl Into<SharedString>,
    summary: TransferSummary,
    expanded: bool,
    on_toggle: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    rows: Vec<AnyElement>,
    cx: &App,
) -> impl IntoElement {
    let id = id.into();
    let list_id = SharedString::from(format!("{id}-list"));
    let hover_bg = ui::bg_hover(cx);
    let count_color = if summary.has_failure() {
        ui::danger(cx)
    } else if summary.active > 0 {
        ui::text_primary(cx)
    } else {
        ui::text_secondary(cx)
    };
    let toggle: ToggleHandler = Rc::new(on_toggle);

    let bar = {
        let toggle = toggle.clone();
        div()
            .id(id.clone())
            .w_full()
            .h(px(QUEUE_BAR_HEIGHT))
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_between()
            .px_3()
            .cursor_pointer()
            .hover(move |s| s.bg(hover_bg))
            .on_click(move |event, window, cx| toggle(event, window, cx))
            .child(
                div()
                    .text_size(px(11.0))
                    .text_color(count_color)
                    .child(summary.label()),
            )
            .child(
                div()
                    .text_size(px(11.0))
                    .text_color(ui::text_tertiary(cx))
                    .child(if expanded { "收起 ▲" } else { "展开 ▼" }),
            )
    };

    div()
        .w_full()
        .flex_shrink_0()
        .border_t_1()
        .border_color(ui::border_light(cx))
        .bg(ui::bg_surface(cx))
        .child(bar)
        .when(expanded, |root| {
            root.child(if rows.is_empty() {
                div()
                    .w_full()
                    .h(px(QUEUE_LIST_HEIGHT))
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(px(11.0))
                    .text_color(ui::text_tertiary(cx))
                    .child("暂无传输记录")
                    .into_any_element()
            } else {
                let mut list = div()
                    .id(list_id)
                    .w_full()
                    .h(px(QUEUE_LIST_HEIGHT))
                    .overflow_y_scroll()
                    .border_t_1()
                    .border_color(theme::rgba_with_alpha(ui::text_tertiary(cx).into(), 0.08));
                for row in rows {
                    list = list.child(row);
                }
                list.into_any_element()
            })
        })
}

/// 记录行外壳（32 高、`px_3`、底部细分隔线）。行内容由调用方给。
pub fn transfer_row(index: usize, content: impl IntoElement, cx: &App) -> Stateful<Div> {
    div()
        .id(("transfer-row", index as u64))
        .w_full()
        .h(px(32.0))
        .flex()
        .items_center()
        .justify_between()
        .px_3()
        .text_size(px(11.0))
        .border_b_1()
        .border_color(theme::rgba_with_alpha(ui::text_tertiary(cx).into(), 0.06))
        .child(content)
}
