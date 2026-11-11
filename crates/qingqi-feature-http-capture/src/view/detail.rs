//! 详情面板分区渲染：时序、头部、正文、概览。

use gpui::{App, InteractiveElement, IntoElement, ParentElement, Styled, div, px};
use qingqi_ui::{theme, ui};

use super::*;

pub(super) fn detail_mini(
    key: &str,
    value: &str,
    value_color: impl Into<gpui::Hsla>,
    cx: &App,
) -> gpui::AnyElement {
    let key = key.to_string();
    let value_color: gpui::Hsla = value_color.into();
    div()
        .flex()
        .flex_col()
        .items_center()
        .text_size(px(11.0))
        .child(div().text_color(ui::text_secondary(cx)).child(key))
        .child(
            div()
                .text_color(value_color)
                .font_family(font_mono())
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .child(value.to_string()),
        )
        .into_any_element()
}

pub(super) fn render_detail_tab_content(
    tab: DetailTab,
    detail: &CapturedExchange,
    cx: &App,
) -> gpui::AnyElement {
    match tab {
        DetailTab::Overview => render_overview_section(detail, cx),
        DetailTab::RequestHeaders => render_headers_section(
            "请求头",
            &detail.request_headers_entries(),
            detail.has_request_headers(),
            cx,
        ),
        DetailTab::RequestBody => render_body_section("请求体", detail.request_body_display(), cx),
        DetailTab::ResponseHeaders => render_headers_section(
            "响应头",
            &detail.response_headers_entries(),
            detail.has_response_headers(),
            cx,
        ),
        DetailTab::ResponseBody => {
            render_body_section("响应体", detail.response_body_display(), cx)
        }
        DetailTab::Timing => render_timing_section(detail, cx),
    }
}

pub(super) fn render_timing_section(detail: &CapturedExchange, cx: &App) -> gpui::AnyElement {
    let rows = detail.timing_rows();
    div()
        .flex()
        .flex_col()
        .gap_px()
        .children(rows.into_iter().map(|(key, value)| {
            div()
                .flex()
                .text_size(px(11.0))
                .font_family(font_mono())
                .p_1()
                .rounded(theme::radius_sm())
                .hover(|s| s.bg(ui::bg_subtle(cx)))
                .child(
                    div()
                        .w(px(80.0))
                        .text_color(ui::text_secondary(cx))
                        .child(key.to_string()),
                )
                .child(div().flex_1().text_color(ui::text_primary(cx)).child(value))
        }))
        .into_any_element()
}

pub(super) fn render_headers_section(
    title: &str,
    entries: &[crate::model::HeaderEntry],
    has_data: bool,
    cx: &App,
) -> gpui::AnyElement {
    if !has_data || entries.is_empty() {
        return render_empty_tab(title, cx);
    }
    div()
        .flex()
        .flex_col()
        .gap_px()
        .children(entries.iter().map(|entry| {
            div()
                .flex()
                .text_size(px(11.0))
                .font_family(font_mono())
                .p_1()
                .rounded(theme::radius_sm())
                .hover(|s| s.bg(ui::bg_subtle(cx)))
                .child(
                    div()
                        .w(px(100.0))
                        .text_color(ui::text_secondary(cx))
                        .child(entry.name.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .text_color(ui::text_primary(cx))
                        .child(entry.value.clone()),
                )
        }))
        .into_any_element()
}

pub(super) fn render_body_section(title: &str, display: BodyDisplay, cx: &App) -> gpui::AnyElement {
    match display {
        BodyDisplay::Empty => render_empty_tab(title, cx),
        BodyDisplay::Hinted(msg) => div()
            .flex_1()
            .flex()
            .items_center()
            .justify_center()
            .p_3()
            .text_size(px(11.0))
            .text_color(ui::text_tertiary(cx))
            .child(msg)
            .into_any_element(),
        BodyDisplay::Text(body) => div()
            .flex()
            .flex_col()
            .p_1()
            .text_size(px(11.0))
            .font_family(font_mono())
            .text_color(ui::text_primary(cx))
            .children(body.lines().map(|line| div().child(line.to_string())))
            .into_any_element(),
    }
}

pub(super) fn render_overview_section(detail: &CapturedExchange, cx: &App) -> gpui::AnyElement {
    let rows: Vec<(&str, String)> = vec![
        ("方法", detail.method.clone()),
        ("URL", detail.url.clone()),
        ("Host", detail.host.clone()),
        (
            "状态",
            if detail.status > 0 {
                detail.status.to_string()
            } else {
                "-".to_string()
            },
        ),
        ("协议", detail.protocol.clone()),
        ("耗时", detail.formatted_duration()),
        ("请求大小", crate::model::format_bytes(detail.request_size)),
        ("响应大小", crate::model::format_bytes(detail.response_size)),
        ("时间", detail.timestamp.clone()),
        (
            "HTTPS",
            if detail.is_https { "是" } else { "否" }.to_string(),
        ),
    ];

    div()
        .flex()
        .flex_col()
        .gap_px()
        .children(rows.into_iter().map(|(key, value)| {
            div()
                .flex()
                .text_size(px(11.0))
                .font_family(font_mono())
                .p_1()
                .rounded(theme::radius_sm())
                .hover(|s| s.bg(ui::bg_subtle(cx)))
                .child(
                    div()
                        .w(px(80.0))
                        .text_color(ui::text_secondary(cx))
                        .child(key.to_string()),
                )
                .child(div().flex_1().text_color(ui::text_primary(cx)).child(value))
        }))
        .into_any_element()
}

pub(super) fn render_empty_tab(label: &str, cx: &App) -> gpui::AnyElement {
    div()
        .flex_1()
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(12.0))
        .text_color(ui::text_tertiary(cx))
        .child(format!("{label}无数据"))
        .into_any_element()
}

pub(super) fn render_composer_response(
    composer_response: Option<ComposedResponse>,
    cx: &App,
) -> gpui::AnyElement {
    match composer_response {
        Some(resp) => {
            let status_color: gpui::Rgba = if resp.status >= 500 {
                tokens(cx).danger.into()
            } else if resp.status >= 400 {
                tokens(cx).warning.into()
            } else if resp.status >= 200 {
                tokens(cx).success.into()
            } else {
                ui::text_secondary(cx).into()
            };
            let resp_headers: Vec<(String, String)> = resp.headers.clone();
            let resp_body = resp.body.clone();
            div()
                .flex()
                .flex_col()
                .gap_1()
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .text_size(px(11.0))
                        .child(
                            div()
                                .font_weight(gpui::FontWeight::SEMIBOLD)
                                .text_color(status_color)
                                .child(format!("{} ", resp.status)),
                        )
                        .child(
                            div()
                                .text_color(ui::text_secondary(cx))
                                .child(format!("{}ms", resp.duration_ms)),
                        ),
                )
                .child(
                    div()
                        .h(px(60.0))
                        .rounded(theme::radius_sm())
                        .bg(ui::bg_subtle(cx))
                        .border_1()
                        .border_color(ui::border_light(cx))
                        .p_1()
                        .overflow_y_scrollbar()
                        .child(
                            div()
                                .text_size(px(10.0))
                                .font_family(ui::font_mono())
                                .text_color(ui::text_secondary(cx))
                                .children(
                                    resp_headers
                                        .iter()
                                        .map(|(k, v)| div().child(format!("{k}: {v}"))),
                                ),
                        ),
                )
                .child(
                    div()
                        .h(px(120.0))
                        .rounded(theme::radius_sm())
                        .bg(ui::bg_subtle(cx))
                        .border_1()
                        .border_color(ui::border_light(cx))
                        .p_1()
                        .overflow_y_scrollbar()
                        .child(
                            div()
                                .text_size(px(11.0))
                                .font_family(ui::font_mono())
                                .text_color(ui::text_primary(cx))
                                .children(
                                    resp_body.lines().map(|line| div().child(line.to_string())),
                                ),
                        ),
                )
                .into_any_element()
        }
        None => div()
            .h(px(80.0))
            .rounded(theme::radius_sm())
            .bg(ui::bg_subtle(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .flex()
            .items_center()
            .justify_center()
            .text_size(px(11.0))
            .text_color(ui::text_tertiary(cx))
            .child("发送请求后，响应将显示在这里")
            .into_any_element(),
    }
}
