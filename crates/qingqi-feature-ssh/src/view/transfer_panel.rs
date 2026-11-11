//! 传输记录面板。
//!
//! 外壳（计数条 + 展开区 + 空提示）由 `ui::patterns::transfer_queue` 提供，
//! 这里只负责把 `TransferRowViewModel` 翻译成一行。

use gpui::*;
use qingqi_ui::ui;
use qingqi_ui::ui::patterns::{TransferSummary, transfer_queue, transfer_row};

pub fn render_transfer_panel(
    transfers: &super::TransferPanelViewModel,
    expanded: bool,
    cx: &mut Context<super::SshView>,
) -> impl IntoElement {
    let summary = TransferSummary::new(
        transfers.active_count,
        transfers.completed_count,
        transfers.failed_count,
    );
    let rows: Vec<AnyElement> = transfers
        .rows
        .iter()
        .enumerate()
        .map(|(index, row)| {
            transfer_row(index, render_transfer_row(row, &*cx), &*cx).into_any_element()
        })
        .collect();

    transfer_queue(
        "ssh-transfer-queue",
        summary,
        expanded,
        cx.listener(|view, _: &ClickEvent, _w, cx| view.toggle_transfer_panel(cx)),
        rows,
        &*cx,
    )
}

fn render_transfer_row(row: &super::TransferRowViewModel, cx: &App) -> impl IntoElement {
    div()
        .w_full()
        .flex()
        .items_center()
        .child(div().mr_2().text_size(px(14.0)).child(row.direction_icon))
        .child(div().flex_1().min_w(px(0.0)).child(row.file_name.clone()))
        .child(render_progress_bar(row))
        .child(
            div()
                .mr_2()
                .ml_2()
                .text_size(px(11.0))
                .text_color(row.status_color)
                .child(row.status_text.clone()),
        )
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_tertiary(cx))
                .child(row.speed_text.clone()),
        )
}

fn render_progress_bar(row: &super::TransferRowViewModel) -> impl IntoElement {
    div()
        .w(px(120.0))
        .h(px(6.0))
        .rounded_full()
        .bg(hsla(0.0, 0.0, 0.0, 0.1))
        .child(
            div()
                .h_full()
                .rounded_full()
                .bg(row.status_color)
                .w(px(120.0 * row.progress_percent as f32 / 100.0)),
        )
}
