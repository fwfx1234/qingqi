//! 列表行渲染：搜索结果、管理列表、空状态与动作行。

use gpui::{
    App, AppContext, Entity, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement, Styled, div, px,
};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::ui::{self, font_mono};

use super::*;

pub(super) fn search_row(
    handle: Entity<QuickLaunchView>,
    query_input: Entity<InputState>,
    selected_running: bool,
    cx: &App,
) -> impl IntoElement {
    let sr_theme = RowTheme::from_app(cx);
    div()
        .h(px(30.0))
        .flex()
        .items_center()
        .gap_1()
        .child(
            div()
                .flex_1()
                .h(px(28.0))
                .rounded(px(4.0))
                .border_1()
                .border_color(ui::border_light(cx))
                .bg(ui::bg_surface(cx))
                .child(
                    Input::new(&query_input)
                        .appearance(false)
                        .bordered(false)
                        .focus_bordered(false)
                        .h(px(28.0))
                        .text_size(px(12.0)),
                ),
        )
        .child(if selected_running {
            action_button("停止选中项", sr_theme, {
                let handle = handle.clone();
                move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| view.stop_selected(cx));
                }
            })
            .into_any_element()
        } else {
            primary_action_button("运行选中项", sr_theme, {
                let handle = handle.clone();
                move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| view.run_selected(cx));
                }
            })
            .into_any_element()
        })
        .child(action_button("查看历史", sr_theme, {
            let handle = handle.clone();
            move |_, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.open_selected_history(cx));
            }
        }))
        .child(action_button("最新结果", sr_theme, {
            let handle = handle.clone();
            move |_, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.open_selected_result(cx));
            }
        }))
        .child(window_action_button("新建动作", sr_theme, {
            let handle = handle.clone();
            move |_, window, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.open_create_editor(window, cx));
            }
        }))
        .child(action_button("清空", sr_theme, move |_, cx| {
            let _ = cx.update_entity(&handle, |view, cx| view.clear_query(cx));
        }))
}

pub(super) fn management_row(
    handle: Entity<QuickLaunchView>,
    action: QuickAction,
    cx: &App,
) -> impl IntoElement {
    let mgmt_theme = RowTheme::from_app(cx);
    let enabled_label = if action.enabled { "停用" } else { "启用" };

    div()
        .rounded(px(6.0))
        .border_1()
        .border_color(ui::border_light(cx))
        .bg(ui::bg_surface(cx))
        .px(px(8.0))
        .py_1()
        .flex()
        .items_center()
        .gap_1p5()
        .child(
            div()
                .flex_1()
                .flex()
                .flex_col()
                .gap(px(1.0))
                .child(
                    div()
                        .text_size(px(11.0))
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .child(format!("已选中: {}", action.name)),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(kind_chip(action.kind.label().to_string(), mgmt_theme))
                        .child(if action.feedback_mode != FeedbackMode::Notification {
                            subtle_chip(
                                feedback_label(action.feedback_mode).to_string(),
                                mgmt_theme,
                            )
                            .into_any_element()
                        } else {
                            div().into_any_element()
                        })
                        .child(if action.enabled {
                            status_chip(
                                String::from("已启用"),
                                gpui::Rgba::from(ui::success(cx)),
                                mgmt_theme,
                            )
                            .into_any_element()
                        } else {
                            status_chip(
                                String::from("已停用"),
                                gpui::Rgba::from(ui::warning(cx)),
                                mgmt_theme,
                            )
                            .into_any_element()
                        })
                        .child(
                            div()
                                .text_size(px(10.0))
                                .text_color(ui::text_secondary(cx))
                                .child(subtitle_for(&action)),
                        ),
                ),
        )
        .child(window_action_button("编辑", mgmt_theme, {
            let handle = handle.clone();
            move |_, window, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.open_selected_editor(window, cx));
            }
        }))
        .child(action_button("复制", mgmt_theme, {
            let handle = handle.clone();
            move |_, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.duplicate_selected(cx));
            }
        }))
        .child(action_button(enabled_label, mgmt_theme, {
            let handle = handle.clone();
            move |_, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.toggle_selected_enabled(cx));
            }
        }))
        .child(action_button("删除", mgmt_theme, move |_, cx| {
            let _ = cx.update_entity(&handle, |view, cx| view.delete_selected(cx));
        }))
}

pub(super) fn empty_state(has_query: bool, cx: &App) -> impl IntoElement {
    let (title, subtitle) = if has_query {
        ("没有匹配的动作", "换个关键词，或者清空当前搜索")
    } else {
        (
            "动作仓库已就绪",
            "当前显示的是 SQLite 动作仓库，支持新建、编辑和运行",
        )
    };

    div()
        .w_full()
        .min_h(px(160.0))
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap_1()
        .child(
            div()
                .size(px(36.0))
                .rounded(px(8.0))
                .bg(ui::bg_subtle(cx))
                .flex()
                .items_center()
                .justify_center()
                .text_size(px(16.0))
                .text_color(ui::accent_color(
                    qingqi_plugin::plugin_spec::PluginAccent::Blue,
                ))
                .child("Q"),
        )
        .child(
            div()
                .text_size(px(12.0))
                .font_weight(gpui::FontWeight::BOLD)
                .child(title),
        )
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child(subtitle),
        )
}

pub(super) fn action_row(
    handle: Entity<QuickLaunchView>,
    action: QuickAction,
    index: usize,
    selected: bool,
    running: bool,
    latest_run_summaries: HashMap<i64, RunSummary>,
    theme: RowTheme,
) -> impl IntoElement + 'static {
    let row_bg = if selected {
        theme.hover_bg
    } else {
        theme.bg_surface
    };
    let parameter_count = action.parameter_specs().len();
    let action_for_run = action.clone();
    let action_for_history = action.clone();
    let action_for_edit = action.clone();
    let action_for_menu = action.clone();
    let menu_handle = handle.clone();
    let run_handle = handle.clone();
    let row_hover_bg = theme.hover_bg;

    div()
        .id(("quick-launch-row", index))
        .h(px(48.0))
        .px(px(8.0))
        .border_b_1()
        .border_color(theme.border)
        .bg(row_bg)
        .hover(move |style| style.bg(row_hover_bg).cursor_pointer())
        .on_click({
            let handle = handle.clone();
            move |_, _, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.select(index, cx));
            }
        })
        .flex()
        .items_center()
        .gap_1p5()
        .child(
            div()
                .size(px(30.0))
                .rounded(px(6.0))
                .bg(theme.bg_subtle)
                .flex()
                .items_center()
                .justify_center()
                .text_size(px(14.0))
                .text_color(theme.accent)
                .child(icon_for_action(&action)),
        )
        .child(
            div()
                .flex_1()
                .flex()
                .flex_col()
                .gap(px(1.0))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(div().text_size(px(12.0)).child(action.name.clone()))
                        .child(kind_chip(action.kind.label().to_string(), theme))
                        .child(if parameter_count > 0 {
                            subtle_chip(format!("{parameter_count} 参数"), theme).into_any_element()
                        } else {
                            div().into_any_element()
                        })
                        .child(if action.feedback_mode != FeedbackMode::Notification {
                            subtle_chip(feedback_label(action.feedback_mode).to_string(), theme)
                                .into_any_element()
                        } else {
                            div().into_any_element()
                        })
                        .child(if running {
                            status_chip(String::from("运行中"), theme.success, theme)
                                .into_any_element()
                        } else {
                            div().into_any_element()
                        })
                        .child(if !running {
                            latest_run_status_chip(action.id, &latest_run_summaries, theme)
                                .into_any_element()
                        } else {
                            div().into_any_element()
                        })
                        .child(if action.enabled {
                            div().into_any_element()
                        } else {
                            status_chip("已停用".to_string(), theme.warning, theme)
                                .into_any_element()
                        }),
                )
                .child(
                    div()
                        .text_size(px(10.0))
                        .font_family(font_mono())
                        .text_color(theme.text_secondary)
                        .child(subtitle_for(&action)),
                ),
        )
        .child(action_button("历史", theme, {
            let handle = handle.clone();
            move |_, cx| {
                let action = action_for_history.clone();
                let _ = cx.update_entity(&handle, |view, cx| view.open_history(action, cx));
            }
        }))
        .child(window_action_button("编辑", theme, {
            let handle = handle.clone();
            move |_, window, cx| {
                let action = action_for_edit.clone();
                let _ = cx.update_entity(&handle, |view, cx| {
                    view.open_edit_editor(action, window, cx);
                });
            }
        }))
        .child(icon_action_button(
            "⋯",
            theme,
            move |event, window, cx| {
                let action = action_for_menu.clone();
                let position = menu_position(event.position(), window);
                let _ = cx.update_entity(&menu_handle, |view, cx| {
                    view.open_action_menu(action, position, cx);
                });
            },
        ))
        .child(if running {
            action_button("停止", theme, move |_, cx| {
                let _ = cx.update_entity(&handle, |view, cx| view.stop_action(action.id, cx));
            })
            .into_any_element()
        } else {
            primary_action_button("运行", theme, move |_, cx| {
                let action = action_for_run.clone();
                let _ = cx.update_entity(&run_handle, |view, cx| view.run_action(action, cx));
            })
            .into_any_element()
        })
}
