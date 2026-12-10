use super::shared::circle_badge;
use crate::service::{ApiEnvironment, ApiRequest, HttpMethod};
use crate::view::ApiDebuggerView;
use gpui::{App, Entity, InteractiveElement, IntoElement, ParentElement, Styled, div, px};
use qingqi_ui::components::theme::Theme;
use qingqi_ui::components::{
    Icon, IconName, Sizable, Size,
    button::{Button, ButtonVariants},
    input::{Input, InputState},
};
use qingqi_ui::layer::MeasuredTarget;
use qingqi_ui::{theme, ui, ui::font_mono, ui::glass};

#[allow(clippy::too_many_arguments)]
pub fn action_bar(
    view: Entity<ApiDebuggerView>,
    _request: ApiRequest,
    environment: ApiEnvironment,
    path_input: Entity<InputState>,
    in_flight: bool,
    cx: &App,
    current_method: HttpMethod,
    method_anchor: MeasuredTarget,
    env_anchor: MeasuredTarget,
) -> impl IntoElement {
    div()
        .px(px(10.0))
        .py(px(6.0))
        .border_b_1()
        .border_color(glass::divider(cx))
        .bg(glass::bar(cx))
        .flex()
        .items_center()
        .gap(px(6.0))
        .child({
            let v = view.clone();
            let current = current_method;
            method_anchor.attach(
                Button::new("api-method-trigger")
                    .ghost()
                    .w(px(76.0))
                    .h(px(30.0))
                    .rounded(px(5.0))
                    .bg(theme::rgba_with_alpha(
                        theme::http_method_color(current.label(), Theme::global(cx).is_dark()),
                        0.10,
                    ))
                    .child({
                        let method_color =
                            theme::http_method_color(current.label(), Theme::global(cx).is_dark());
                        div()
                            .px(px(8.0))
                            .flex()
                            .items_center()
                            .gap(px(4.0))
                            .child(
                                div()
                                    .font_family(font_mono())
                                    .text_size(px(11.0))
                                    .font_weight(gpui::FontWeight::BOLD)
                                    .text_color(method_color)
                                    .whitespace_nowrap()
                                    .flex_1()
                                    .child(current.label()),
                            )
                            .child(
                                Icon::new(IconName::ChevronDown)
                                    .size(px(10.0))
                                    .text_color(method_color),
                            )
                    })
                    .on_click(move |_, _, cx| {
                        v.update(cx, |view, cx| view.toggle_method_menu(cx));
                    }),
            )
        })
        .child({
            let url_view = view.clone();
            div()
                .flex_1()
                .h(px(32.0))
                .rounded(px(6.0))
                .border_1()
                .border_color(glass::divider(cx))
                .bg(glass::inset(cx))
                .px(px(10.0))
                .flex()
                .items_center()
                .gap(px(6.0))
                .child(
                    div()
                        .flex_shrink_0()
                        .font_family(font_mono())
                        .text_size(px(11.0))
                        .text_color(ui::text_tertiary(cx))
                        .child(environment.base_url.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w(px(0.0))
                        .child(api_input(path_input, 30.0)),
                )
                .on_key_down(move |event, _window, cx| {
                    if event.keystroke.key == "enter" {
                        url_view.update(cx, |view, cx| view.send_request(cx));
                    }
                })
        })
        .child({
            let v = view.clone();
            let selected_env = environment.clone();
            let primary = ui::text_primary(cx);
            let secondary = ui::text_secondary(cx);
            let badge = selected_env.badge.clone();
            let color = selected_env.color;
            let name = selected_env.name.clone();
            env_anchor.attach(
                Button::new("api-env-trigger")
                    .ghost()
                    .w(px(104.0))
                    .h(px(26.0))
                    .rounded(px(5.0))
                    .bg(theme::rgba_with_alpha(ui::bg_surface(cx).into(), 0.10))
                    .child(
                        div()
                            .px(px(6.0))
                            .flex()
                            .items_center()
                            .gap(px(4.0))
                            .child(circle_badge(&badge, color, 12.0))
                            .child(
                                div()
                                    .flex_1()
                                    .text_size(px(11.0))
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .text_color(primary)
                                    .whitespace_nowrap()
                                    .child(name),
                            )
                            .child(
                                Icon::new(IconName::ChevronDown)
                                    .size(px(10.0))
                                    .text_color(secondary),
                            ),
                    )
                    .on_click(move |_, _, cx| {
                        v.update(cx, |view, cx| view.toggle_env_menu(cx));
                    }),
            )
        })
        .child(if in_flight {
            Button::new("api-cancel-btn")
                .danger()
                .label("取消")
                .with_size(Size::Small)
                .on_click(move |_, _, cx| {
                    view.update(cx, |view, cx| view.cancel_request(cx));
                })
                .into_any_element()
        } else {
            Button::new("api-send-btn")
                .primary()
                .icon(IconName::ArrowRight)
                .label("发送")
                .with_size(Size::Small)
                .on_click({
                    let view = view.clone();
                    move |_, _, cx| {
                        view.update(cx, |view, cx| view.send_request(cx));
                    }
                })
                .into_any_element()
        })
}

fn api_input(input: Entity<InputState>, height: f32) -> Input {
    Input::new(&input)
        .appearance(false)
        .bordered(false)
        .focus_bordered(false)
        .h(px(height))
        .text_size(px(11.0))
}
