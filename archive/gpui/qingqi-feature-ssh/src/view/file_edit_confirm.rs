//! 外部编辑完成后，询问是否回传远程（基于 Popover 的 Modal 模板）

use gpui::{App, Entity, ParentElement, Styled, px};
use qingqi_ui::layer::Modal;
use qingqi_ui::token::FONT_BODY;
use qingqi_ui::ui;

pub fn file_edit_confirm_modal(
    handle: Entity<super::SshView>,
    file_name: &str,
    cx: &App,
) -> qingqi_ui::layer::Modal {
    let body_color = ui::text_secondary(cx);
    let cancel = handle.clone();
    let upload = handle.clone();
    Modal::new("ssh-file-edit-confirm")
        .title("上传回服务器？")
        .content(
            gpui::div()
                .text_size(px(FONT_BODY))
                .text_color(body_color)
                .child(format!(
                    "「{file_name}」已在系统编辑器中保存，是否将本地更改上传至远程？"
                )),
        )
        .secondary("不上传", move |_, _, cx| {
            cancel.update(cx, |view, cx| view.cancel_external_edit(cx));
        })
        .primary("上传", move |_, _, cx| {
            upload.update(cx, |view, cx| view.confirm_upload_external_edit(cx));
        })
        .on_dismiss(move |_, cx| {
            handle.update(cx, |view, cx| view.cancel_external_edit(cx));
        })
}
