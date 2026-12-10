use super::shared::{section_micro_label, transparent_surface};
use crate::service::{ApiRequest, AuthType, BodyMode, EditorTab};
use crate::view::ApiDebuggerView;
use crate::view::types::{AuthFormInputs, KvEditorTarget, KvRow};
use gpui::{
    App, Entity, InteractiveElement, IntoElement, ParentElement, StatefulInteractiveElement,
    Styled, div, hsla, prelude::FluentBuilder, px,
};
use qingqi_ui::components::button::{Button, ButtonVariants};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::components::styled::Size;
use qingqi_ui::components::theme::Theme;
use qingqi_ui::{theme, ui, ui::glass};

pub fn editor_panel(
    view: Entity<ApiDebuggerView>,
    editor_tab: EditorTab,
    text_input: Option<Entity<InputState>>,
    kv_rows: Vec<KvRow>,
    body_urlencoded_rows: Vec<KvRow>,
    body_form_data_rows: Vec<KvRow>,
    auth_form: AuthFormInputs,
    body_mode: BodyMode,
    auth_type: AuthType,
    request: ApiRequest,
    cx: &App,
) -> impl IntoElement {
    let label = editor_tab.label();
    let tabs_view = view.clone();
    let subtoolbar_view = view.clone();
    let mode_row = match editor_tab {
        EditorTab::Body => {
            let bm_view = subtoolbar_view.clone();
            let modes = BodyMode::all();
            let mut row = div()
                .px(px(10.0))
                .py(px(4.0))
                .flex()
                .items_center()
                .gap(px(4.0));
            for (i, mode) in modes.iter().enumerate() {
                let label = mode.label();
                let is_active = mode == &body_mode;
                let bm_click = bm_view.clone();
                let mode_val = mode.as_str().to_string();
                row = row.child(
                    div()
                        .id(("api-body-mode-btn", i))
                        .px(px(8.0))
                        .py(px(3.0))
                        .rounded(px(4.0))
                        .text_size(px(10.0))
                        .text_color(if is_active {
                            Theme::global(cx).foreground
                        } else {
                            ui::text_tertiary(cx)
                        })
                        .bg(if is_active {
                            theme::rgba_with_alpha(Theme::global(cx).foreground.into(), 0.055)
                        } else {
                            hsla(0.0, 0.0, 0.0, 0.0)
                        })
                        .hover(move |style| {
                            style
                                .cursor_pointer()
                                .bg(glass::hover_bg(cx))
                                .text_color(Theme::global(cx).foreground)
                        })
                        .on_click(move |_, _window, cx| {
                            bm_click.update(cx, |view, cx| {
                                view.set_body_mode(BodyMode::from_db(&mode_val), cx);
                            });
                        })
                        .child(label),
                );
            }
            row = row.child(div().flex_1());
            match body_mode {
                BodyMode::Json => {
                    let fmt_view = bm_view.clone();
                    row = row.child(
                        Button::new("api-body-format-json")
                            .ghost()
                            .label("格式化")
                            .with_size(Size::XSmall)
                            .on_click(move |_, _, cx| {
                                fmt_view.update(cx, |view, cx| view.format_json_body(cx));
                            }),
                    );
                }
                BodyMode::Binary => {
                    let pick_view = bm_view.clone();
                    row = row.child(
                        Button::new("api-body-pick-file")
                            .ghost()
                            .label("选择文件")
                            .with_size(Size::XSmall)
                            .on_click(move |_, _, cx| {
                                pick_view.update(cx, |view, cx| view.pick_binary_file(cx));
                            }),
                    );
                }
                _ => {}
            }
            row.into_any_element()
        }
        EditorTab::Auth => {
            let au_view = subtoolbar_view.clone();
            let types = AuthType::all();
            let mut row = div()
                .px(px(10.0))
                .py(px(4.0))
                .flex()
                .items_center()
                .gap(px(4.0));
            for (i, at) in types.iter().enumerate() {
                let label = at.label();
                let is_active = at == &auth_type;
                let au_click = au_view.clone();
                let at_val = at.as_str().to_string();
                row = row.child(
                    div()
                        .id(("api-auth-type-btn", i))
                        .px(px(8.0))
                        .py(px(3.0))
                        .rounded(px(4.0))
                        .text_size(px(10.0))
                        .text_color(if is_active {
                            Theme::global(cx).foreground
                        } else {
                            ui::text_tertiary(cx)
                        })
                        .bg(if is_active {
                            theme::rgba_with_alpha(Theme::global(cx).foreground.into(), 0.055)
                        } else {
                            hsla(0.0, 0.0, 0.0, 0.0)
                        })
                        .hover(move |style| {
                            style
                                .cursor_pointer()
                                .bg(glass::hover_bg(cx))
                                .text_color(Theme::global(cx).foreground)
                        })
                        .on_click(move |_, _window, cx| {
                            au_click.update(cx, |view, cx| {
                                view.auth_type = AuthType::from_db(&at_val);
                                view.sync_auth_to_model(cx);
                                view.persist_workspace();
                            });
                        })
                        .child(label),
                );
            }
            row.into_any_element()
        }
        _ => div().into_any_element(),
    };

    // 设计稿 05：五页签「参数 / 请求头 / 请求体 / 鉴权 / 脚本」。
    // 路径参数、Cookies、后置脚本收进「更多」，功能不删除。
    let primary_tabs = [
        (0usize, EditorTab::Params),
        (3, EditorTab::Headers),
        (2, EditorTab::Body),
        (5, EditorTab::Auth),
        (6, EditorTab::PreOps),
    ];
    let overflow_tabs = [
        (1usize, EditorTab::Path),
        (4, EditorTab::Cookies),
        (7, EditorTab::PostOps),
    ];
    let overflow_active = overflow_tabs.iter().any(|(_, tab)| *tab == editor_tab);
    let more_view = view.clone();

    div()
        .flex_1()
        .min_h(px(300.0))
        .bg(glass::panel(cx))
        .flex()
        .flex_col()
        .child(
            div()
                .h(px(40.0))
                .px(px(14.0))
                .border_b_1()
                .border_color(glass::divider(cx))
                .flex()
                .items_center()
                .gap(px(2.0))
                .children(primary_tabs.into_iter().map(move |(index, tab)| {
                    let (indicator, muted) = tab_indicator(tab, &request, body_mode);
                    editor_tab_button(
                        tabs_view.clone(),
                        index,
                        tab,
                        tab == editor_tab,
                        indicator,
                        muted,
                        cx,
                    )
                }))
                .child(
                    div()
                        .id("api-editor-tab-more")
                        .h(px(28.0))
                        .px(px(8.0))
                        .flex()
                        .items_center()
                        .gap(px(3.0))
                        .rounded(px(6.0))
                        .text_size(px(12.0))
                        .text_color(if overflow_active {
                            Theme::global(cx).foreground
                        } else {
                            ui::text_tertiary(cx)
                        })
                        .hover(|style| {
                            style
                                .bg(glass::hover_bg(cx))
                                .text_color(Theme::global(cx).foreground)
                                .cursor_pointer()
                        })
                        .child(if overflow_active {
                            editor_tab.label()
                        } else {
                            "更多"
                        })
                        .child(
                            div()
                                .text_size(px(9.0))
                                .text_color(ui::text_tertiary(cx))
                                .child("▾"),
                        )
                        .on_click(move |_, _, cx| {
                            more_view.update(cx, |view, cx| {
                                // 循环落在「更多」内的页签：点击一次前进一个，
                                // 长按可继续切到下一个（不引入额外浮层依赖）。
                                let current = view.editor_tab;
                                let order =
                                    [EditorTab::Path, EditorTab::Cookies, EditorTab::PostOps];
                                let next = match order.iter().position(|t| *t == current) {
                                    Some(i) => order[(i + 1) % order.len()],
                                    None => order[0],
                                };
                                view.sync_models(cx);
                                view.editor_tab = next;
                                view.sync_models(cx);
                                view.persist_workspace();
                            });
                        }),
                ),
        )
        .child(mode_row)
        .child(
            div()
                .id("api-editor-scroll")
                .flex_1()
                .min_h(px(0.0))
                .overflow_y_scroll()
                .scrollbar_width(px(4.0))
                .p(px(12.0))
                .child(match editor_tab {
                    EditorTab::Params
                    | EditorTab::Headers
                    | EditorTab::Path
                    | EditorTab::Cookies => super::kv_editor::kv_editor_table(
                        view.clone(),
                        KvEditorTarget::Tab(editor_tab),
                        kv_rows,
                        editor_tab == EditorTab::Params,
                        false,
                        cx,
                    )
                    .into_any_element(),
                    EditorTab::Auth => {
                        super::auth_panel::auth_form_panel(view.clone(), auth_type, auth_form, cx)
                            .into_any_element()
                    }
                    EditorTab::Body
                        if matches!(body_mode, BodyMode::FormUrlEncoded | BodyMode::FormData) =>
                    {
                        let rows = if body_mode == BodyMode::FormData {
                            body_form_data_rows
                        } else {
                            body_urlencoded_rows
                        };
                        super::kv_editor::kv_editor_table(
                            view.clone(),
                            KvEditorTarget::Body(body_mode),
                            rows,
                            false,
                            body_mode == BodyMode::FormData,
                            cx,
                        )
                        .into_any_element()
                    }
                    EditorTab::Body if body_mode == BodyMode::None => div()
                        .h(px(160.0))
                        .flex()
                        .items_center()
                        .justify_center()
                        .text_size(px(11.0))
                        .text_color(ui::text_tertiary(cx))
                        .child("当前请求不发送 Body")
                        .into_any_element(),
                    _ => {
                        let input = text_input.expect("non-KV editor tab must have a text input");
                        let hint = if editor_tab == EditorTab::Body {
                            match body_mode {
                                BodyMode::FormData => {
                                    Some("每行一个字段：key=value；文件用 key=@/path/to/file。")
                                }
                                BodyMode::FormUrlEncoded => {
                                    Some("每行一个字段：key=value（发送时拼接为 a=1&b=2）。")
                                }
                                BodyMode::Binary => Some("填写文件路径，或点击右上角“选择文件”。"),
                                _ => None,
                            }
                        } else {
                            None
                        };
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(8.0))
                            .child(section_micro_label(label, cx))
                            .when_some(hint, |column, text| column.child(auth_hint(text, cx)))
                            .child(
                                div()
                                    .rounded(px(6.0))
                                    .border_1()
                                    .border_color(glass::divider(cx))
                                    .bg(glass::inset(cx))
                                    .overflow_hidden()
                                    .child(api_input(input, 220.0)),
                            )
                            .into_any_element()
                    }
                }),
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

pub fn editor_tab_button(
    view: Entity<ApiDebuggerView>,
    index: usize,
    tab: EditorTab,
    active: bool,
    indicator: Option<String>,
    indicator_muted: bool,
    cx: &App,
) -> impl IntoElement {
    div()
        .id(("api-editor-tab", index))
        .h(px(28.0))
        .px(px(8.0))
        .rounded(px(6.0))
        .bg(transparent_surface(cx))
        .text_size(px(12.0))
        .font_weight(if active {
            gpui::FontWeight::SEMIBOLD
        } else {
            gpui::FontWeight::NORMAL
        })
        .text_color(if active {
            Theme::global(cx).foreground
        } else {
            ui::text_secondary(cx)
        })
        .hover(move |style| {
            style
                .bg(glass::hover_bg(cx))
                .text_color(Theme::global(cx).foreground)
                .cursor_pointer()
        })
        .flex()
        .items_center()
        .gap(px(5.0))
        .child(tab.label())
        .when_some(indicator, |tab, indicator| {
            tab.child(
                div()
                    .min_w(px(15.0))
                    .h(px(15.0))
                    .px(px(4.0))
                    .rounded(px(5.0))
                    .bg(theme::rgba_with_alpha(
                        Theme::global(cx).foreground.into(),
                        if indicator_muted { 0.035 } else { 0.09 },
                    ))
                    .text_size(px(9.0))
                    .text_color(if indicator_muted {
                        ui::text_tertiary(cx)
                    } else {
                        Theme::global(cx).foreground
                    })
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(indicator),
            )
        })
        .on_click(move |_, _window, cx| {
            view.update(cx, |view, cx| {
                view.sync_models(cx);
                view.editor_tab = tab;
                view.sync_models(cx);
                view.persist_workspace();
            });
        })
}

fn tab_indicator(
    tab: EditorTab,
    request: &ApiRequest,
    body_mode: BodyMode,
) -> (Option<String>, bool) {
    let rows = match tab {
        EditorTab::Params => Some(&request.params),
        EditorTab::Path => Some(&request.path_rows),
        EditorTab::Headers => Some(&request.headers),
        EditorTab::Cookies => Some(&request.cookies),
        _ => None,
    };
    if let Some(rows) = rows {
        let configured = rows.iter().filter(|row| !row.key.trim().is_empty()).count();
        let enabled = rows
            .iter()
            .any(|row| row.enabled && !row.key.trim().is_empty());
        return ((configured > 0).then(|| configured.to_string()), !enabled);
    }
    match tab {
        EditorTab::Body => {
            let has_content = match body_mode {
                BodyMode::FormUrlEncoded | BodyMode::FormData => request
                    .body_payloads
                    .rows(body_mode)
                    .iter()
                    .any(|row| !row.key.trim().is_empty()),
                BodyMode::None => false,
                mode => !request.body_payloads.raw(mode).trim().is_empty(),
            };
            (has_content.then(|| body_mode.label().to_string()), false)
        }
        EditorTab::Auth => (
            request
                .auth
                .iter()
                .any(|row| !row.key.trim().is_empty())
                .then(|| String::from("•")),
            false,
        ),
        EditorTab::PreOps => (
            (!request.pre_ops.trim().is_empty()).then(|| String::from("•")),
            false,
        ),
        EditorTab::PostOps => (
            (!request.post_ops.trim().is_empty()).then(|| String::from("•")),
            false,
        ),
        _ => (None, false),
    }
}

fn auth_hint(text: &'static str, cx: &App) -> impl IntoElement {
    div()
        .text_size(px(10.0))
        .text_color(ui::text_tertiary(cx))
        .child(text)
}
