//! 动作菜单、浮层外壳与删除确认。

use gpui::{
    App, AppContext, Entity, InteractiveElement, IntoElement, ParentElement, Pixels,
    Point, StatefulInteractiveElement, Styled, Window, div, px,
};
use qingqi_ui::components::button::{Button, ButtonVariants};
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::{
    theme,
    ui::{self, components},
};

use super::*;

pub(super) fn overlay_shell(
    cx: &App,
    backdrop_id: &'static str,
    on_close: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
    content: impl IntoElement,
) -> impl IntoElement {
    components::overlay_host(
        backdrop_id,
        move |event, _window, cx| on_close(event, cx),
        content,
        cx,
    )
}

pub(super) fn menu_overlay_shell(
    handle: Entity<QuickLaunchView>,
    menu: ActionMenuState,
    running: bool,
    cx: &App,
) -> impl IntoElement {
    div()
        .size_full()
        .absolute()
        .top_0()
        .left_0()
        .child(
            div()
                .size_full()
                .absolute()
                .top_0()
                .left_0()
                .bg(hsla(0.0, 0.0, 0.0, 0.001))
                .id("quick-launch-menu-backdrop")
                .on_click({
                    let handle = handle.clone();
                    move |_, _window, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_action_menu(cx));
                    }
                }),
        )
        .child(
            div()
                .absolute()
                .top(menu.position.y)
                .left(menu.position.x)
                .w(px(160.0))
                .rounded(px(6.0))
                .border_1()
                .border_color(ui::border_light(cx))
                .bg(ui::bg_surface(cx))
                .shadow_lg()
                .p_1()
                .flex()
                .flex_col()
                .gap(px(2.0))
                .children(action_menu_items(handle, menu.action, running, cx)),
        )
}

pub(super) fn primary_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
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
    on_click: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .on_click(move |event, _window, cx| on_click(event, cx))
}

pub(super) fn window_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .on_click(move |event, window, cx| on_click(event, window, cx))
}

pub(super) fn icon_action_button(
    label: &'static str,
    _theme: RowTheme,
    on_click: impl Fn(&gpui::ClickEvent, &mut Window, &mut App) + 'static,
) -> impl IntoElement + 'static {
    Button::new(label)
        .label(label)
        .small()
        .with_size(qingqi_ui::components::styled::Size::Size(px(26.0)))
        .compact()
        .on_click(move |event, window, cx| on_click(event, window, cx))
}

pub(super) fn action_menu_items(
    handle: Entity<QuickLaunchView>,
    action: QuickAction,
    running: bool,
    cx: &App,
) -> Vec<gpui::AnyElement> {
    let mut items = Vec::new();

    if running {
        items.push(
            action_menu_item("停止", true, cx, {
                let handle = handle.clone();
                let action = action.clone();
                move |_, cx| {
                    let action = action.clone();
                    let _ = cx.update_entity(&handle, |view, cx| {
                        view.stop_action(action.id, cx);
                        view.close_action_menu(cx);
                    });
                }
            })
            .into_any_element(),
        );
    }

    items.push(
        action_menu_item(
            if action.enabled { "停用" } else { "启用" },
            false,
            cx,
            {
                let handle = handle.clone();
                let action = action.clone();
                move |_, cx| {
                    let action = action.clone();
                    let _ = cx.update_entity(&handle, |view, cx| {
                        view.set_action_enabled(action.clone(), !action.enabled, cx);
                    });
                }
            },
        )
        .into_any_element(),
    );
    items.push(
        action_menu_item("复制", false, cx, {
            let handle = handle.clone();
            let action = action.clone();
            move |_, cx| {
                let action = action.clone();
                let _ = cx.update_entity(&handle, |view, cx| {
                    view.duplicate_action(action, cx);
                });
            }
        })
        .into_any_element(),
    );
    items.push(
        action_menu_item("查看运行历史", false, cx, {
            let handle = handle.clone();
            let action = action.clone();
            move |_, cx| {
                let action = action.clone();
                let _ = cx.update_entity(&handle, |view, cx| {
                    view.open_action_history(action, cx);
                });
            }
        })
        .into_any_element(),
    );
    items.push(action_menu_separator(cx).into_any_element());
    items.push(
        action_menu_item("删除", true, cx, move |_, cx| {
            let action = action.clone();
            let _ = cx.update_entity(&handle, |view, cx| {
                view.request_delete_action(action, cx);
            });
        })
        .into_any_element(),
    );

    items
}

pub(super) fn action_menu_item(
    label: &'static str,
    destructive: bool,
    cx: &App,
    on_click: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
) -> impl IntoElement {
    let hover_bg = ui::row_hover(cx);
    div()
        .id(label)
        .h(px(26.0))
        .w_full()
        .px(px(8.0))
        .rounded(px(4.0))
        .hover(move |style| style.bg(hover_bg).cursor_pointer())
        .flex()
        .items_center()
        .text_size(px(10.0))
        .text_color(if destructive {
            ui::danger(cx)
        } else {
            ui::text_primary(cx)
        })
        .child(label)
        .on_click(move |event, _window, cx| on_click(event, cx))
}

pub(super) fn action_menu_separator(cx: &App) -> impl IntoElement {
    div()
        .w_full()
        .h(px(1.0))
        .my(px(2.0))
        .bg(ui::border_light(cx))
}

pub(super) fn menu_position(click: Point<Pixels>, window: &Window) -> Point<Pixels> {
    let viewport = window.bounds().size;
    let width = px(160.0);
    let height = px(144.0);
    let margin = px(12.0);
    let max_x = (viewport.width - width - margin).max(margin);
    let max_y = (viewport.height - height - margin).max(margin);
    point(
        click.x.min(max_x).max(margin),
        click.y.min(max_y).max(margin),
    )
}

pub(super) fn delete_confirm_sheet(
    handle: Entity<QuickLaunchView>,
    delete_confirm: DeleteConfirmState,
    cx: &App,
) -> impl IntoElement {
    let dc_theme = RowTheme::from_app(cx);
    div()
        .w(px(380.0))
        .rounded(theme::radius_sheet())
        .border_1()
        .border_color(ui::border_light(cx))
        .bg(ui::bg_surface(cx))
        .shadow_lg()
        .flex()
        .flex_col()
        .child(
            div()
                .px_3()
                .py_3()
                .flex()
                .flex_col()
                .gap_1()
                .child(
                    div()
                        .text_size(px(14.0))
                        .font_weight(gpui::FontWeight::BOLD)
                        .child("删除动作"),
                )
                .child(
                    div()
                        .text_size(px(10.0))
                        .line_height(px(14.0))
                        .text_color(ui::text_secondary(cx))
                        .child(format!(
                            "确定要删除动作 “{}” 吗？此操作不可撤销。",
                            delete_confirm.action_name
                        )),
                ),
        )
        .child(
            div()
                .px_3()
                .py_2()
                .border_t_1()
                .border_color(ui::border_light(cx))
                .flex()
                .justify_end()
                .gap_1()
                .child(action_button("取消", dc_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| {
                            view.close_delete_confirm(cx);
                        });
                    }
                }))
                .child(destructive_action_button("删除", cx, move |_, cx| {
                    let action_id = delete_confirm.action_id;
                    let _ = cx.update_entity(&handle, |view, cx| {
                        view.confirm_delete_action(action_id, cx);
                    });
                })),
        )
}
