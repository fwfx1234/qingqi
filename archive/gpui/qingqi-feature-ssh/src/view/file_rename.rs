//! 文件重命名弹窗（基于 Popover 的 Modal 模板）

use gpui::{App, Entity, Focusable, InteractiveElement, ParentElement, Styled, px};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::layer::Modal;

/// 重命名输入弹窗。输入框拿到默认焦点，弹出即可直接打字。
pub fn file_rename_modal(
    handle: Entity<super::SshView>,
    rename_input: Entity<InputState>,
    cx: &App,
) -> Modal {
    let cancel = handle.clone();
    let confirm = handle.clone();
    let focus = rename_input.read(cx).focus_handle(cx);
    Modal::new("ssh-file-rename")
        .title("重命名")
        .content(
            gpui::div()
                .id("ssh-file-rename-input")
                .h(px(32.0))
                .child(Input::new(&rename_input)),
        )
        .secondary("取消", move |_, _, cx| {
            cancel.update(cx, |view, cx| view.close_file_rename(cx));
        })
        .primary("确定", move |_, _, cx| {
            confirm.update(cx, |view, cx| view.confirm_file_rename(cx));
        })
        .default_focus(&focus)
        .on_dismiss(move |_, cx| {
            handle.update(cx, |view, cx| view.close_file_rename(cx));
        })
}
