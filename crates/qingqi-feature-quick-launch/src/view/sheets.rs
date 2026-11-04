//! 浮层卡片：动作编辑器、参数补全、历史记录与执行结果。

use gpui::{
    App, AppContext, Context, Entity, InteractiveElement, IntoElement, ParentElement, Pixels, StatefulInteractiveElement, Styled, div, px,
};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::{
    theme,
    ui::{self, font_mono},
};

use super::*;

pub(super) fn action_editor_sheet(
    handle: Entity<QuickLaunchView>,
    editor: ActionEditorState,
    cx: &App,
) -> impl IntoElement {
    let ed_theme = RowTheme::from_app(cx);
    let title = match editor.mode {
        ActionEditorMode::Create => "新建动作",
        ActionEditorMode::Edit(_) => "编辑动作",
    };
    let target_label = match editor.kind {
        ActionKind::Script => match editor.script_source {
            ScriptSource::Inline => "脚本内容",
            ScriptSource::Path => "脚本路径",
        },
        ActionKind::OpenPath => "目标路径",
        ActionKind::OpenUrl => "URL",
    };
    let target_hint = match editor.kind {
        ActionKind::Script => match editor.script_source {
            ScriptSource::Inline => "如：open -a Safari; echo done",
            ScriptSource::Path => "/path/to/script.sh",
        },
        ActionKind::OpenPath => "/Applications/Safari.app",
        ActionKind::OpenUrl => "https://example.com",
    };

    div()
        .w(px(480.0))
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
                .py_2()
                .border_b_1()
                .border_color(ui::border_light(cx))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .text_size(px(14.0))
                        .font_weight(gpui::FontWeight::BOLD)
                        .child(title),
                )
                .child(action_button("关闭", ed_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_editor(cx));
                    }
                })),
        )
        .child(
            div().px_3().py_2().max_h(px(480.0)).child(
                div()
                    .id("quick-launch-editor-scroll")
                    .overflow_y_scroll()
                    .flex()
                    .flex_col()
                    .gap_1p5()
                    .child(editor_field("名称", editor.name_input, cx))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child("类型"),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child(segment_button(
                                        "脚本",
                                        editor.kind == ActionKind::Script,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_kind(ActionKind::Script, cx);
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "打开路径",
                                        editor.kind == ActionKind::OpenPath,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_kind(ActionKind::OpenPath, cx);
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "打开链接",
                                        editor.kind == ActionKind::OpenUrl,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_kind(ActionKind::OpenUrl, cx);
                                                });
                                            }
                                        },
                                    )),
                            ),
                    )
                    .child(if editor.kind == ActionKind::Script {
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child("脚本类型"),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child(segment_button(
                                        "Shell",
                                        editor.script_type == ScriptType::Shell,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_type(
                                                        ScriptType::Shell,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "Node",
                                        editor.script_type == ScriptType::Node,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_type(
                                                        ScriptType::Node,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "Python",
                                        editor.script_type == ScriptType::Python,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_type(
                                                        ScriptType::Python,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "其他",
                                        editor.script_type == ScriptType::Other,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_type(
                                                        ScriptType::Other,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    )),
                            )
                            .into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if editor.kind == ActionKind::Script {
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child("脚本来源"),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child(segment_button(
                                        "文件",
                                        editor.script_source == ScriptSource::Path,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_source(
                                                        ScriptSource::Path,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "内联",
                                        editor.script_source == ScriptSource::Inline,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_script_source(
                                                        ScriptSource::Inline,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    )),
                            )
                            .into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if editor.kind == ActionKind::Script {
                        editor_field("解释器（可选覆盖）", editor.interpreter_input, cx)
                            .into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if matches!(editor.kind, ActionKind::OpenPath)
                        || (editor.kind == ActionKind::Script
                            && editor.script_source == ScriptSource::Path)
                    {
                        editor_picker_field(
                            handle.clone(),
                            target_label,
                            "选择…",
                            editor.target_input,
                            cx,
                            QuickLaunchView::pick_editor_target,
                        )
                        .into_any_element()
                    } else {
                        editor_field(target_label, editor.target_input, cx).into_any_element()
                    })
                    .child(
                        div()
                            .text_size(px(10.0))
                            .text_color(ui::text_secondary(cx))
                            .child(target_hint),
                    )
                    .child(if editor.kind != ActionKind::OpenUrl {
                        editor_field("运行参数", editor.args_input, cx).into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if editor.kind == ActionKind::Script {
                        editor_picker_field(
                            handle.clone(),
                            "工作目录",
                            "选择…",
                            editor.cwd_input,
                            cx,
                            QuickLaunchView::pick_editor_cwd,
                        )
                        .into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if editor.kind == ActionKind::Script {
                        editor_field("环境变量（每行 KEY=VALUE）", editor.env_input, cx)
                            .into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(if editor.kind == ActionKind::Script {
                        editor_field("超时（秒）", editor.timeout_input, cx).into_any_element()
                    } else {
                        div().into_any_element()
                    })
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child("反馈方式"),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child(segment_button(
                                        "静默",
                                        editor.feedback_mode == FeedbackMode::Silent,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_feedback_mode(
                                                        FeedbackMode::Silent,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "弹窗",
                                        editor.feedback_mode == FeedbackMode::Popup,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_feedback_mode(
                                                        FeedbackMode::Popup,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    ))
                                    .child(segment_button(
                                        "通知",
                                        editor.feedback_mode == FeedbackMode::Notification,
                                        cx,
                                        {
                                            let handle = handle.clone();
                                            move |_, cx| {
                                                let _ = cx.update_entity(&handle, |view, cx| {
                                                    view.set_editor_feedback_mode(
                                                        FeedbackMode::Notification,
                                                        cx,
                                                    );
                                                });
                                            }
                                        },
                                    )),
                            ),
                    )
                    .child(editor_field(
                        "关键词（逗号分隔）",
                        editor.keywords_input,
                        cx,
                    ))
                    .child(editor_field(
                        "前缀（逗号分隔）",
                        editor.prefixes_input,
                        cx,
                    ))
                    .child(editor_field("图标字符（可选）", editor.icon_input, cx))
                    .child(editor_field("描述", editor.description_input, cx))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .rounded(px(6.0))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .bg(ui::bg_surface(cx))
                            .px(px(8.0))
                            .py_1()
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .gap(px(1.0))
                                    .child(div().text_size(px(10.0)).child("启用"))
                                    .child(
                                        div()
                                            .text_size(px(10.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(if editor.enabled {
                                                "创建后会注册到启动器"
                                            } else {
                                                "保存在动作仓库，但不会出现在启动器"
                                            }),
                                    ),
                            )
                            .child(action_button(
                                if editor.enabled {
                                    "已启用"
                                } else {
                                    "已停用"
                                },
                                ed_theme,
                                {
                                    let handle = handle.clone();
                                    move |_, cx| {
                                        let _ = cx.update_entity(&handle, |view, cx| {
                                            view.toggle_editor_enabled(cx);
                                        });
                                    }
                                },
                            )),
                    )
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(
                                "提示：在脚本、解释器、路径、参数、cwd、env 中使用 ${name} 可声明运行时参数。",
                            ),
                    ),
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
                .child(action_button("取消", ed_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_editor(cx));
                    }
                }))
                .child(primary_action_button("保存", ed_theme, move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| view.save_editor(cx));
                })),
        )
}

pub(super) fn editor_target_placeholder(kind: ActionKind, script_source: ScriptSource) -> &'static str {
    match kind {
        ActionKind::Script => match script_source {
            ScriptSource::Inline => "脚本内容 / 支持多行",
            ScriptSource::Path => "脚本路径",
        },
        ActionKind::OpenPath => "目标路径",
        ActionKind::OpenUrl => "URL",
    }
}

pub(super) fn editor_field(label: &'static str, input: Entity<InputState>, cx: &App) -> impl IntoElement {
    div()
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child(label),
        )
        .child(
            div()
                .rounded(px(6.0))
                .border_1()
                .border_color(ui::border_light(cx))
                .bg(ui::bg_surface(cx))
                .child(sheet_input_element(input, px(28.0))),
        )
}

pub(super) fn editor_picker_field(
    handle: Entity<QuickLaunchView>,
    label: &'static str,
    button_label: &'static str,
    input: Entity<InputState>,
    cx: &App,
    on_pick: fn(&mut QuickLaunchView, &mut Context<QuickLaunchView>),
) -> impl IntoElement {
    let epf_theme = RowTheme::from_app(cx);
    div()
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child(label),
        )
        .child(
            div()
                .flex()
                .items_center()
                .gap_1()
                .child(
                    div()
                        .flex_1()
                        .rounded(px(6.0))
                        .border_1()
                        .border_color(ui::border_light(cx))
                        .bg(ui::bg_surface(cx))
                        .child(sheet_input_element(input, px(28.0))),
                )
                .child(action_button(button_label, epf_theme, move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| on_pick(view, cx));
                })),
        )
}

pub(super) fn pending_sheet(
    handle: Entity<QuickLaunchView>,
    pending: PendingExecution,
    cx: &App,
) -> impl IntoElement {
    let pd_theme = RowTheme::from_app(cx);
    div()
        .w(px(440.0))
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
                .py_2()
                .border_b_1()
                .border_color(ui::border_light(cx))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(1.0))
                        .child(
                            div()
                                .text_size(px(14.0))
                                .font_weight(gpui::FontWeight::BOLD)
                                .child(format!("执行 {}", pending.action_name)),
                        )
                        .child(
                            div()
                                .text_size(px(10.0))
                                .text_color(ui::text_secondary(cx))
                                .child("该动作包含参数占位符，先填写再执行"),
                        ),
                )
                .child(action_button("取消", pd_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_pending(cx));
                    }
                })),
        )
        .child(
            div().px_3().py_2().flex().flex_col().gap_1p5().children(
                pending
                    .fields
                    .into_iter()
                    .enumerate()
                    .map(|(index, field)| parameter_row(field, index, cx)),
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
                .child(action_button("稍后", pd_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_pending(cx));
                    }
                }))
                .child(primary_action_button("执行", pd_theme, move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| view.submit_pending(cx));
                })),
        )
}

pub(super) fn parameter_row(field: PendingParameterField, index: usize, cx: &App) -> impl IntoElement {
    let input = field.input;
    div()
        .id(("quick-launch-parameter", index))
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child(field.name),
        )
        .child(
            div()
                .rounded(px(6.0))
                .border_1()
                .border_color(ui::border_light(cx))
                .bg(ui::bg_surface(cx))
                .children(input.map(|input| sheet_input_element(input, px(28.0)))),
        )
}

pub(super) fn sheet_input_element(state: Entity<InputState>, height: Pixels) -> Input {
    Input::new(&state)
        .appearance(false)
        .bordered(false)
        .focus_bordered(false)
        .h(height)
        .text_size(px(11.0))
}

pub(super) fn history_sheet(
    handle: Entity<QuickLaunchView>,
    history: HistorySheetState,
    cx: &App,
) -> impl IntoElement {
    let hs_theme = RowTheme::from_app(cx);
    div()
        .w(px(560.0))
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
                .py_2()
                .border_b_1()
                .border_color(ui::border_light(cx))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(1.0))
                        .child(
                            div()
                                .text_size(px(14.0))
                                .font_weight(gpui::FontWeight::BOLD)
                                .child(format!("{} 的运行历史", history.action_name)),
                        )
                        .child(
                            div()
                                .text_size(px(10.0))
                                .text_color(ui::text_secondary(cx))
                                .child(format!("最近 {} 条记录", history.runs.len())),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(action_button("刷新", hs_theme, {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |view, cx| {
                                    view.refresh_history_panel(cx);
                                });
                            }
                        }))
                        .child(action_button("关闭", hs_theme, {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ =
                                    cx.update_entity(&handle, |view, cx| view.close_history(cx));
                            }
                        })),
                ),
        )
        .child(if history.runs.is_empty() {
            div()
                .min_h(px(140.0))
                .flex()
                .items_center()
                .justify_center()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child("还没有运行记录")
                .into_any_element()
        } else {
            div()
                .px_2()
                .py_2()
                .flex()
                .flex_col()
                .gap_1p5()
                .children(history.runs.into_iter().enumerate().map(|(index, run)| {
                    history_row(handle.clone(), history.action_name.clone(), run, index, cx)
                }))
                .into_any_element()
        })
}

pub(super) fn history_row(
    handle: Entity<QuickLaunchView>,
    action_name: String,
    run: QuickRun,
    index: usize,
    cx: &App,
) -> impl IntoElement {
    let hr_theme = RowTheme::from_app(cx);
    let tone = run_status_color(run.status, &hr_theme);
    let preview = if !run.stderr.trim().is_empty() {
        preview_text(&run.stderr)
    } else if !run.stdout.trim().is_empty() {
        preview_text(&run.stdout)
    } else {
        run.message.clone()
    };
    let run_for_result = run.clone();
    let rerun_action_id = run.action_id;
    let rerun_handle = handle.clone();

    div()
        .id(("quick-launch-history-row", index))
        .rounded(px(6.0))
        .border_1()
        .border_color(ui::border_light(cx))
        .bg(ui::bg_surface(cx))
        .px_2()
        .py_2()
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .flex()
                .items_center()
                .gap_1()
                .child(status_chip(
                    run_status_label(run.status).to_string(),
                    gpui::Rgba::from(tone),
                    hr_theme,
                ))
                .child(
                    div()
                        .text_size(px(10.0))
                        .text_color(ui::text_secondary(cx))
                        .child(run.started_at.clone()),
                )
                .child(div().flex_1())
                .child(
                    div()
                        .text_size(px(10.0))
                        .text_color(ui::text_secondary(cx))
                        .child(format!("{} ms", run.duration_ms)),
                )
                .child(if let Some(code) = run.exit_code {
                    subtle_chip(format!("exit {code}"), hr_theme).into_any_element()
                } else {
                    div().into_any_element()
                }),
        )
        .child(div().text_size(px(10.0)).child(run.message.clone()))
        .child(
            div()
                .flex()
                .items_end()
                .gap_2()
                .child(
                    div()
                        .flex_1()
                        .text_size(px(10.0))
                        .font_family(font_mono())
                        .text_color(if run.stderr.trim().is_empty() {
                            ui::text_secondary(cx)
                        } else {
                            tone
                        })
                        .child(preview),
                )
                .child(action_button("重新运行", hr_theme, move |_, cx| {
                    let _ = cx.update_entity(&rerun_handle, |view, cx| {
                        view.rerun_action_by_id(rerun_action_id, cx);
                    });
                }))
                .child(action_button("详情", hr_theme, move |_, cx| {
                    let action_name = action_name.clone();
                    let run = run_for_result.clone();
                    let _ = cx.update_entity(&handle, |view, cx| {
                        view.open_result(action_name, run, cx);
                    });
                })),
        )
}

pub(super) fn result_sheet(
    handle: Entity<QuickLaunchView>,
    result: ResultSheetState,
    cx: &App,
) -> impl IntoElement {
    let result_theme = RowTheme::from_app(cx);
    let tone = run_status_color(result.run.status, &result_theme);
    let ok = result.run.status == RunStatus::Success;
    let status_line = result_meta_text(&result.run);
    let stderr_color = if result.run.stderr.trim().is_empty() {
        ui::text_secondary(cx)
    } else {
        tone
    };
    let rerun_action_id = result.run.action_id;
    let rerun_handle = handle.clone();

    div()
        .w(px(500.0))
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
                .py_2()
                .border_b_1()
                .border_color(ui::border_light(cx))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .text_size(px(14.0))
                        .font_weight(gpui::FontWeight::BOLD)
                        .child("执行结果"),
                )
                .child(action_button("关闭", result_theme, {
                    let handle = handle.clone();
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_result(cx));
                    }
                })),
        )
        .child(
            div().px_3().py_2().max_h(px(420.0)).child(
                div()
                    .id("quick-launch-result-scroll")
                    .overflow_y_scroll()
                    .flex()
                    .flex_col()
                    .gap_1p5()
                    .child(
                        div()
                            .flex()
                            .items_start()
                            .gap_2()
                            .child(
                                div()
                                    .size(px(24.0))
                                    .rounded(px(12.0))
                                    .bg(if ok {
                                        hsla(0.36, 0.72, 0.42, 0.16)
                                    } else {
                                        hsla(0.0, 0.82, 0.58, 0.16)
                                    })
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(14.0))
                                    .font_weight(gpui::FontWeight::BOLD)
                                    .text_color(tone)
                                    .child(if ok { "✓" } else { "!" }),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .flex()
                                    .flex_col()
                                    .gap(px(1.0))
                                    .child(
                                        div()
                                            .text_size(px(12.0))
                                            .font_weight(gpui::FontWeight::MEDIUM)
                                            .child(result.action_name),
                                    )
                                    .child(
                                        div()
                                            .text_size(px(10.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(status_line),
                                    ),
                            ),
                    )
                    .child(
                        div()
                            .text_size(px(10.0))
                            .text_color(ui::text_secondary(cx))
                            .child(result.run.message.clone()),
                    )
                    .child(result_block(
                        handle.clone(),
                        "stdout",
                        result.run.stdout,
                        ui::text_primary(cx),
                        "复制 stdout",
                        QuickLaunchView::copy_result_stdout,
                        cx,
                    ))
                    .child(result_block(
                        handle.clone(),
                        "stderr",
                        result.run.stderr,
                        stderr_color,
                        "复制 stderr",
                        QuickLaunchView::copy_result_stderr,
                        cx,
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
                .justify_between()
                .child(action_button("重新运行", result_theme, move |_, cx| {
                    let _ = cx.update_entity(&rerun_handle, |view, cx| {
                        view.rerun_action_by_id(rerun_action_id, cx);
                    });
                }))
                .child(primary_action_button(
                    "完成",
                    result_theme,
                    move |_, cx| {
                        let _ = cx.update_entity(&handle, |view, cx| view.close_result(cx));
                    },
                )),
        )
}

pub(super) fn result_block(
    handle: Entity<QuickLaunchView>,
    title: &'static str,
    content: String,
    text_color: gpui::Hsla,
    copy_label: &'static str,
    on_copy: fn(&mut QuickLaunchView, &mut Context<QuickLaunchView>),
    cx: &App,
) -> impl IntoElement {
    let rb_theme = RowTheme::from_app(cx);
    div()
        .flex()
        .flex_col()
        .gap_1()
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .text_size(px(10.0))
                        .text_color(ui::text_secondary(cx))
                        .child(title),
                )
                .child(action_button(copy_label, rb_theme, move |_, cx| {
                    let _ = cx.update_entity(&handle, |view, cx| on_copy(view, cx));
                })),
        )
        .child(
            div()
                .rounded(px(6.0))
                .border_1()
                .border_color(ui::border_light(cx))
                .bg(ui::bg_surface(cx))
                .max_h(px(140.0))
                .child(
                    div()
                        .id(title)
                        .overflow_y_scroll()
                        .px_2()
                        .py_1()
                        .text_size(px(10.0))
                        .font_family(font_mono())
                        .text_color(text_color)
                        .child(result_block_text(&content)),
                ),
        )
}
