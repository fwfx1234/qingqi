use super::*;
use qingqi_ui::ui::components::{
    controls::{pill_button, toggle_control},
    settings_row,
};

pub(super) fn settings_panel(
    handle: Entity<ClipboardView>,
    config: ClipboardConfig,
    ignore_patterns_input: Entity<InputState>,
    max_text_chars_input: Entity<InputState>,
    hotkey_input: Entity<InputState>,
    cx: &App,
) -> impl IntoElement {
    let app = cx;

    div()
        .size_full()
        .flex()
        .flex_col()
        .gap(px(20.0))
        .p(px(20.0))
        .child(ui::section_card(app).flex().flex_col().children(vec![
                settings_row(
                    "文本采集",
                    if config.capture_text {
                        "当前开启，新的文本会写入历史"
                    } else {
                        "当前关闭，新的文本不会进入历史"
                    },
                    toggle_control("toggle-capture-text", config.capture_text, {
                        let handle = handle.clone();
                        move |cx: &mut App| {
                            let _ = cx.update_entity(&handle, |panel, cx| {
                                panel.toggle_capture_text(cx);
                                cx.notify();
                            });
                        }
                    }),
                    app,
                )
                    .into_any_element(),
                settings_row(
                    "图片采集",
                    if config.capture_image {
                        "当前开启，后续图片剪贴板将进入历史"
                    } else {
                        "当前关闭，后续图片剪贴板会被跳过"
                    },
                    toggle_control("toggle-capture-image", config.capture_image, {
                        let handle = handle.clone();
                        move |cx: &mut App| {
                            let _ = cx.update_entity(&handle, |panel, cx| {
                                panel.toggle_capture_image(cx);
                                cx.notify();
                            });
                        }
                    }),
                    app,
                )
                    .into_any_element(),
                settings_row(
                    "文件采集",
                    if config.capture_files {
                        "当前开启，后续文件剪贴板将进入历史"
                    } else {
                        "当前关闭，后续文件剪贴板会被跳过"
                    },
                    toggle_control("toggle-capture-files", config.capture_files, {
                        let handle = handle.clone();
                        move |cx: &mut App| {
                            let _ = cx.update_entity(&handle, |panel, cx| {
                                panel.toggle_capture_files(cx);
                                cx.notify();
                            });
                        }
                    }),
                    app,
                )
                    .into_any_element(),
            ]))
        .child(ui::section_card(app).flex().flex_col().children(vec![
                settings_row(
                    "文本长度上限",
                    format!("当前上限 {} 字符，超过后跳过采集", config.max_text_chars),
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(
                            div()
                                .w(px(120.0))
                                .child(Input::new(&max_text_chars_input).shell()),
                        )
                        .child(pill_button("保存", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.save_max_text_chars(cx);
                                    cx.notify();
                                });
                            }
                        }))
                        .child(pill_button("4k", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.set_max_text_chars(4_096, cx);
                                    cx.notify();
                                });
                            }
                        }))
                        .child(pill_button("20k", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.set_max_text_chars(20_000, cx);
                                    cx.notify();
                                });
                            }
                        }))
                        .child(pill_button("100k", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.set_max_text_chars(100_000, cx);
                                    cx.notify();
                                });
                            }
                        })),
                    app,
                )
                    .into_any_element(),
                settings_row(
                    "过滤规则",
                    format!(
                        "当前 {} 条规则；命中内容在采集阶段跳过，支持正则",
                        config.ignore_patterns.len()
                    ),
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(
                            div()
                                .w(px(200.0))
                                .child(Input::new(&ignore_patterns_input).shell()),
                        )
                        .child(pill_button("保存规则", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.save_ignore_patterns(cx);
                                    cx.notify();
                                });
                            }
                        }))
                        .child(pill_button("清空规则", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.clear_ignore_patterns(cx);
                                    cx.notify();
                                });
                            }
                        })),
                    app,
                )
                    .into_any_element(),
            ]))
        .child(
            ui::section_card(app).flex().flex_col().children(vec![
                settings_row(
                    "打开快捷键",
                    format!("当前保存为 {}；保存后立即重新注册", config.hotkey),
                    div()
                        .flex()
                        .items_center()
                        .gap_1()
                        .child(div().w(px(140.0)).child(Input::new(&hotkey_input).shell()))
                        .child(pill_button("保存快捷键", {
                            let handle = handle.clone();
                            move |_, cx| {
                                let _ = cx.update_entity(&handle, |panel, cx| {
                                    panel.save_hotkey(cx);
                                    cx.notify();
                                });
                            }
                        })),
                    app,
                )
                .into_any_element(),
            ]),
        )
}

pub(super) fn format_ignore_patterns(config: &ClipboardConfig) -> String {
    config.ignore_patterns.join("\n")
}
