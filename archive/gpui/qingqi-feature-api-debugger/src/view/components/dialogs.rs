use crate::view::ApiDebuggerView;
use gpui::{
    App, Entity, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement,
    Styled, div, px,
};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::components::theme::Theme;
use qingqi_ui::{theme, ui, ui::glass};

pub fn curl_import_dialog(
    view: Entity<ApiDebuggerView>,
    curl_import_input: Entity<InputState>,
    cx: &App,
) -> impl IntoElement {
    let import_view = view.clone();
    let cancel_view = view.clone();
    // 设计稿 22：实时解析当前输入，给一行识别结果（方法 · Header 数 · Body 类型）。
    let curl_text = curl_import_input.read(cx).value().to_string();
    let parse_line: Option<Result<String, String>> = if curl_text.trim().is_empty() {
        None
    } else {
        Some(match crate::curl_parser::parse_curl(&curl_text) {
            Ok(parsed) => {
                let body_label = match parsed.body_mode {
                    crate::model::BodyMode::None => "无 Body".to_string(),
                    crate::model::BodyMode::Json => "JSON Body".to_string(),
                    crate::model::BodyMode::FormUrlEncoded | crate::model::BodyMode::FormData => {
                        "Form Body".to_string()
                    }
                    other => format!("{} Body", other.as_str()),
                };
                Ok(format!(
                    "识别为 {} · {} 个 Header · {}",
                    if parsed.method.is_empty() {
                        "GET"
                    } else {
                        &parsed.method
                    },
                    parsed.headers.len(),
                    body_label
                ))
            }
            Err(error) => Err(error),
        })
    };
    div()
        .w(px(520.0))
        .rounded(px(16.0))
        .border_1()
        .border_color(glass::border(cx))
        .bg(glass::bg(cx))
        .overflow_hidden()
        .flex()
        .flex_col()
        .child(
            div()
                .h(px(44.0))
                .px(px(18.0))
                .border_b_1()
                .border_color(ui::border_light(cx))
                .bg(theme::rgba_with_alpha(
                    Theme::global(cx).list.into(),
                    if Theme::global(cx).is_dark() {
                        0.34
                    } else {
                        0.52
                    },
                ))
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div()
                        .text_sm()
                        .font_weight(gpui::FontWeight::SEMIBOLD)
                        .text_color(Theme::global(cx).foreground)
                        .child("导入 cURL"),
                )
                .child(
                    div()
                        .text_xs()
                        .font_family(ui::font_mono())
                        .text_color(Theme::global(cx).muted_foreground)
                        .child("esc"),
                ),
        )
        .child(
            div()
                .p(px(16.0))
                .flex()
                .flex_col()
                .gap(px(12.0))
                .child(
                    div()
                        .text_xs()
                        .text_color(Theme::global(cx).muted_foreground)
                        .child("解析结果将作为顶层请求加入侧栏"),
                )
                .child(
                    div()
                        .id("curl-import-textarea-wrapper")
                        .child(api_input(curl_import_input, 220.0)),
                )
                .children(parse_line.map(|line| {
                    // 设计稿 22：绿点 + 识别结果；失败给一行原因。
                    let (color, message) = match line {
                        Ok(text) => (ui::success(cx), text),
                        Err(reason) => (ui::danger(cx), format!("无法识别：{reason}")),
                    };
                    div()
                        .flex()
                        .items_center()
                        .gap(px(8.0))
                        .child(div().size(px(7.0)).rounded_full().bg(color))
                        .child(div().text_xs().text_color(color).child(message))
                }))
                .child(
                    div()
                        .flex()
                        .justify_end()
                        .gap(px(8.0))
                        .child(
                            div()
                                .id("curl-import-cancel-btn")
                                .px(px(16.0))
                                .py(px(6.0))
                                .rounded(px(6.0))
                                .bg(theme::rgba_with_alpha(
                                    Theme::global(cx).list.into(),
                                    if Theme::global(cx).is_dark() {
                                        0.5
                                    } else {
                                        0.7
                                    },
                                ))
                                .text_xs()
                                .text_color(Theme::global(cx).muted_foreground)
                                .cursor_pointer()
                                .on_click(move |_event, _window, cx| {
                                    cancel_view.update(cx, |view, _cx| {
                                        view.show_curl_import = false;
                                    });
                                })
                                .child("取消"),
                        )
                        .child(
                            div()
                                .id("curl-import-ok-btn")
                                .px(px(16.0))
                                .py(px(6.0))
                                .rounded(px(6.0))
                                .bg(Theme::global(cx).accent)
                                .text_xs()
                                .text_color(gpui::white())
                                .cursor_pointer()
                                .on_click(move |_event, _window, cx| {
                                    import_view.update(cx, |view, cx| {
                                        view.import_curl(cx);
                                    });
                                })
                                .child("导入"),
                        ),
                ),
        )
}

pub fn rename_dialog(
    view: Entity<ApiDebuggerView>,
    rename_input: Entity<InputState>,
    cx: &App,
) -> impl IntoElement {
    let confirm_view = view.clone();
    let cancel_view = view.clone();
    div()
        .w(px(420.0))
        .rounded(px(16.0))
        .border_1()
        .border_color(glass::border(cx))
        .bg(glass::bg(cx))
        .overflow_hidden()
        .flex()
        .flex_col()
        .child(
            div()
                .h(px(44.0))
                .px(px(18.0))
                .border_b_1()
                .border_color(ui::border_light(cx))
                .bg(theme::rgba_with_alpha(
                    Theme::global(cx).list.into(),
                    if Theme::global(cx).is_dark() {
                        0.34
                    } else {
                        0.52
                    },
                ))
                .flex()
                .items_center()
                .child(
                    div()
                        .text_sm()
                        .text_color(Theme::global(cx).muted_foreground)
                        .child("重命名"),
                ),
        )
        .child(
            div()
                .p(px(16.0))
                .flex()
                .flex_col()
                .gap(px(12.0))
                .child(
                    div()
                        .text_xs()
                        .text_color(Theme::global(cx).muted_foreground)
                        .child("输入新的名称"),
                )
                .child(
                    div()
                        .id("api-rename-input-wrapper")
                        .child(api_input(rename_input, 32.0)),
                )
                .child(
                    div()
                        .flex()
                        .justify_end()
                        .gap(px(8.0))
                        .child(
                            div()
                                .id("api-rename-cancel-btn")
                                .px(px(16.0))
                                .py(px(6.0))
                                .rounded(px(6.0))
                                .bg(theme::rgba_with_alpha(
                                    Theme::global(cx).list.into(),
                                    if Theme::global(cx).is_dark() {
                                        0.5
                                    } else {
                                        0.7
                                    },
                                ))
                                .text_xs()
                                .text_color(Theme::global(cx).muted_foreground)
                                .cursor_pointer()
                                .on_click(move |_event, _window, cx| {
                                    cancel_view.update(cx, |view, _cx| {
                                        view.show_rename = false;
                                    });
                                })
                                .child("取消"),
                        )
                        .child(
                            div()
                                .id("api-rename-ok-btn")
                                .px(px(16.0))
                                .py(px(6.0))
                                .rounded(px(6.0))
                                .bg(Theme::global(cx).primary)
                                .text_xs()
                                .text_color(Theme::global(cx).foreground)
                                .cursor_pointer()
                                .on_click(move |_event, _window, cx| {
                                    confirm_view.update(cx, |view, cx| {
                                        view.confirm_rename(cx);
                                    });
                                })
                                .child("确定"),
                        ),
                ),
        )
}

fn api_input(input: Entity<InputState>, height: f32) -> Input {
    Input::new(&input)
        .appearance(false)
        .bordered(false)
        .focus_bordered(false)
        .h(px(height))
        .text_size(px(11.0))
}
