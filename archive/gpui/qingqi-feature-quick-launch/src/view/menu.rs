//! 动作菜单、按钮与删除确认。
//!
//! 弹层一律走 `qingqi_ui::layer`：动作菜单是 `Menu`（锚定鼠标位置，视口夹取交给
//! `anchored`），删除确认是 `Modal`。此前这里自建了一套 0.001 alpha 的假遮罩和
//! 手工 clamp 的 `menu_position`，是"弹层被遮挡/定位不对"的典型来源。

use gpui::{App, ClickEvent, Entity, IntoElement, Window};
use qingqi_ui::components::button::{Button, ButtonVariants};
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::layer::{Menu, MenuItem};

use super::*;

pub(super) fn primary_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&ClickEvent, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .primary()
        .on_click(move |event, _window, cx| on_click(event, cx))
}

pub(super) fn action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&ClickEvent, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .on_click(move |event, _window, cx| on_click(event, cx))
}

pub(super) fn window_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .on_click(move |event, window, cx| on_click(event, window, cx))
}

pub(super) fn icon_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .with_size(qingqi_ui::components::styled::Size::Size(gpui::px(26.0)))
        .compact()
        .on_click(move |event, window, cx| on_click(event, window, cx))
}

/// 行尾「⋯」弹出动作菜单。
///
/// 位置直接用鼠标坐标，越界由 `anchored().snap_to_window_with_margin` 夹回窗口，
/// 不再手工算 `menu_position`。
pub(super) fn action_menu(
    handle: Entity<QuickLaunchView>,
    menu: ActionMenuState,
    running: bool,
) -> Menu {
    let action = menu.action.clone();
    let mut built = Menu::at("quick-launch-action-menu", menu.position).width(gpui::px(168.0));

    if running {
        let target = handle.clone();
        let act = action.clone();
        built = built.item(
            MenuItem::new("停止")
                .danger(true)
                .on_click(move |_, _, cx| {
                    let act = act.clone();
                    target.update(cx, |view, cx| {
                        view.stop_action(act.id, cx);
                        view.close_action_menu(cx);
                    });
                }),
        );
    }

    // 启用 / 停用
    let target = handle.clone();
    let act = action.clone();
    built = built.item(
        MenuItem::new(if action.enabled { "停用" } else { "启用" }).on_click(move |_, _, cx| {
            let act = act.clone();
            target.update(cx, |view, cx| {
                view.set_action_enabled(act.clone(), !act.enabled, cx);
                view.close_action_menu(cx);
            });
        }),
    );

    // 复制
    let target = handle.clone();
    let act = action.clone();
    built = built.item(MenuItem::new("复制").on_click(move |_, _, cx| {
        let act = act.clone();
        target.update(cx, |view, cx| {
            view.duplicate_action(act, cx);
            view.close_action_menu(cx);
        });
    }));

    // 运行历史
    let target = handle.clone();
    let act = action.clone();
    built = built.item(MenuItem::new("查看运行历史").on_click(move |_, _, cx| {
        let act = act.clone();
        target.update(cx, |view, cx| {
            view.open_action_history(act, cx);
        });
    }));

    // 删除（危险项，分隔开）
    let target = handle.clone();
    let act = action.clone();
    built = built.divider().item(
        MenuItem::new("删除")
            .danger(true)
            .on_click(move |_, _, cx| {
                let act = act.clone();
                target.update(cx, |view, cx| {
                    view.request_delete_action(act, cx);
                });
            }),
    );

    let dismiss_target = handle;
    built.on_dismiss(move |_, cx| {
        dismiss_target.update(cx, |view, cx| view.close_action_menu(cx));
    })
}

/// 删除确认：设计稿 §25 的统一结构（420 宽 / 危险图标 / 红主按钮 / 取消在左）。
pub(super) fn delete_confirm_modal(
    handle: Entity<QuickLaunchView>,
    delete_confirm: &DeleteConfirmState,
    cx: &App,
) -> QingqiModal {
    let action_id = delete_confirm.action_id;
    let cancel_target = handle.clone();
    let confirm_target = handle.clone();
    let dismiss_target = handle;
    qingqi_ui::layer::confirm(
        "quick-launch-delete-confirm",
        "删除动作",
        format!(
            "确定要删除动作 “{}” 吗？此操作不可撤销。",
            delete_confirm.action_name
        ),
        cx,
    )
    .width(gpui::px(380.0))
    .secondary("取消", move |_, _, cx| {
        cancel_target.update(cx, |view, cx| view.close_delete_confirm(cx));
    })
    .primary("删除", move |_, _, cx| {
        confirm_target.update(cx, |view, cx| {
            view.confirm_delete_action(action_id, cx);
        });
    })
    .on_dismiss(move |_, cx| {
        dismiss_target.update(cx, |view, cx| view.close_delete_confirm(cx));
    })
}

/// 复用 `Modal` 类型，避免调用点写长路径。
pub(super) type QingqiModal = qingqi_ui::layer::Modal;
