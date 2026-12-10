//! Profile 右键菜单（`qingqi_ui::layer::Menu`）。
//!
//! 菜单不再自己算位置、自己画遮罩：只声明「内容 + 锚点」，由窗口根的
//! `layer_host` 用 `deferred` 统一绘制，恒在最上层。

use gpui::{Entity, Pixels, Point, px};
use qingqi_ui::layer::{Menu, MenuItem};

use super::SshView;

#[derive(Clone, Copy)]
enum ProfileAction {
    Connect,
    Edit,
    Delete,
}

/// 构建 profile 右键菜单：锚点就是右键时的窗口坐标。
pub fn profile_menu(position: Point<Pixels>, profile_id: i64, handle: Entity<SshView>) -> Menu {
    let dismiss_handle = handle.clone();
    Menu::at("ssh-profile-menu", position)
        .width(px(160.0))
        .item(action_item(
            "连接",
            handle.clone(),
            profile_id,
            ProfileAction::Connect,
        ))
        .item(action_item(
            "编辑",
            handle.clone(),
            profile_id,
            ProfileAction::Edit,
        ))
        .divider()
        .item(action_item("删除", handle, profile_id, ProfileAction::Delete).danger(true))
        .on_dismiss(move |_, cx| {
            dismiss_handle.update(cx, |view, cx| view.close_profile_context_menu(cx));
        })
}

fn action_item(
    label: &'static str,
    handle: Entity<SshView>,
    profile_id: i64,
    action: ProfileAction,
) -> MenuItem {
    MenuItem::new(label).on_click(move |_, _, cx| {
        handle.update(cx, |view, cx| {
            view.close_profile_context_menu(cx);
            match action {
                ProfileAction::Connect => view.connect_profile(profile_id, cx),
                ProfileAction::Edit => view.open_profile_editor(Some(profile_id), cx),
                ProfileAction::Delete => view.delete_profile(profile_id, cx),
            }
        });
    })
}
