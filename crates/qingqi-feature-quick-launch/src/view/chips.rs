//! 状态徽标与小尺寸按钮原语。

use gpui::{
    App, IntoElement, ParentElement, Styled, div, px,
};
use qingqi_ui::components::button::{Button, ButtonVariants};
use qingqi_ui::components::styled::{Selectable, Sizable};
use qingqi_ui::ui::{self};

use super::*;

pub(super) fn destructive_action_button(
    label: &'static str,
    _cx: &App,
    on_click: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
) -> impl IntoElement {
    Button::new(label)
        .label(label)
        .small()
        .danger()
        .on_click(move |event, _window, cx| on_click(event, cx))
}

pub(super) fn kind_chip(label: String, theme: RowTheme) -> impl IntoElement + 'static {
    div()
        .h(px(18.0))
        .px(px(6.0))
        .rounded(px(3.0))
        .bg(theme.primary)
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(9.0))
        .text_color(ui::accent_color(
            qingqi_plugin::plugin_spec::PluginAccent::Blue,
        ))
        .child(label)
}

pub(super) fn subtle_chip(label: String, theme: RowTheme) -> impl IntoElement + 'static {
    div()
        .h(px(18.0))
        .px(px(6.0))
        .rounded(px(3.0))
        .bg(theme.background)
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(9.0))
        .text_color(theme.text_secondary)
        .child(label)
}

pub(super) fn status_chip(label: String, tone: gpui::Rgba, theme: RowTheme) -> impl IntoElement + 'static {
    div()
        .h(px(18.0))
        .px(px(6.0))
        .rounded(px(3.0))
        .bg(if theme.is_dark {
            hsla(0.0, 0.0, 1.0, 0.08)
        } else {
            hsla(0.0, 0.0, 0.0, 0.05)
        })
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(9.0))
        .text_color(tone)
        .child(label)
}

pub(super) fn latest_run_status_chip(
    action_id: i64,
    latest_run_summaries: &HashMap<i64, RunSummary>,
    theme: RowTheme,
) -> impl IntoElement + 'static {
    let Some(summary) = latest_run_summaries.get(&action_id) else {
        return div().into_any_element();
    };
    let tone = run_status_color(summary.status, &theme);
    div()
        .h(px(18.0))
        .px(px(6.0))
        .rounded(px(3.0))
        .bg(hsla(0.0, 0.0, if theme.is_dark { 1.0 } else { 0.0 }, 0.06))
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(9.0))
        .text_color(tone)
        .child(summary.chip_label())
        .into_any_element()
}

pub(super) fn segment_button(
    label: &'static str,
    active: bool,
    _cx: &App,
    on_click: impl Fn(&gpui::ClickEvent, &mut App) + 'static,
) -> impl IntoElement {
    Button::new(label)
        .label(label)
        .small()
        .selected(active)
        .on_click(move |event, _window, cx| on_click(event, cx))
}
