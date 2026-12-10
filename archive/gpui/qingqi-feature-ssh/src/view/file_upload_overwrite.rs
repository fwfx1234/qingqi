//! 上传覆盖确认弹窗（基于 Popover 的 Modal 模板）

use gpui::{App, Entity, ParentElement, Styled, px};
use qingqi_ui::layer::Modal;
use qingqi_ui::token::FONT_BODY;
use qingqi_ui::ui;

pub fn upload_overwrite_modal(
    handle: Entity<super::SshView>,
    total_items: usize,
    conflict_count: usize,
    sample_name: &str,
    cx: &App,
) -> qingqi_ui::layer::Modal {
    let body_color = ui::text_secondary(cx);
    let single_file = total_items <= 1 && conflict_count <= 1;
    let detail = if single_file {
        format!("远程已存在「{sample_name}」，是否覆盖？")
    } else {
        format!("远程已有 {conflict_count} 个同名文件/文件夹（如「{sample_name}」），是否覆盖？")
    };

    let cancel = handle.clone();
    let skip = handle.clone();
    let replace = handle.clone();
    let mut modal = Modal::new("ssh-upload-overwrite")
        .title(if single_file {
            "文件已存在"
        } else {
            "部分文件已存在"
        })
        .content(
            gpui::div()
                .text_size(px(FONT_BODY))
                .text_color(body_color)
                .child(detail),
        )
        .secondary("取消", move |_, _, cx| {
            cancel.update(cx, |view, cx| view.cancel_pending_upload(cx));
        });
    if !single_file {
        modal = modal.tertiary("跳过已有", move |_, _, cx| {
            skip.update(cx, |view, cx| view.confirm_pending_upload(false, cx));
        });
    }
    modal
        .primary(
            if single_file {
                "覆盖"
            } else {
                "全部覆盖"
            },
            move |_, _, cx| {
                replace.update(cx, |view, cx| view.confirm_pending_upload(true, cx));
            },
        )
        .on_dismiss(move |_, cx| {
            handle.update(cx, |view, cx| view.cancel_pending_upload(cx));
        })
}
