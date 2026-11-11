use super::*;
use std::sync::Arc;

use gpui::{UniformListScrollHandle, hsla, uniform_list};
use qingqi_ui::components::button::{Button, ButtonVariants};
use qingqi_ui::components::scroll::{Scrollbar, ScrollbarShow};
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::components::styled::Size as ComponentSize;
use qingqi_ui::components::theme::Theme;
use qingqi_ui::icon;
use qingqi_ui::ui::components::{SegItem, Segmented};
use qingqi_ui::ui::patterns::{ViewState, state_view};

/// 设计稿 08 的 7 类筛选顺序：全部 · 文本 · 图片 · 链接 · 文件 · 代码 · 置顶。
pub(super) fn keyboard_filters() -> [ClipboardFilter; 7] {
    [
        ClipboardFilter::All,
        ClipboardFilter::Text,
        ClipboardFilter::Image,
        ClipboardFilter::Link,
        ClipboardFilter::Files,
        ClipboardFilter::Code,
        ClipboardFilter::Pinned,
    ]
}

/// 设计稿 08：筛选行是整窗宽度的文字 Tab 行，搜索框靠右。
pub(super) fn history_filter_row(
    handle: Entity<ClipboardView>,
    current_filter: ClipboardFilter,
    query_input: Entity<InputState>,
    cx: &App,
) -> gpui::Div {
    div()
        .flex_none()
        .h(px(44.0))
        .pl(px(12.0))
        .pr(px(12.0))
        .flex()
        .items_center()
        .gap(px(8.0))
        .border_b_1()
        .border_color(ui::glass::divider(cx))
        .child(render_filter_tabs(handle, current_filter, cx))
        .child(div().flex_1())
        .child(search_field(query_input, cx).w(px(200.0)))
}

pub(super) fn history_page(
    handle: Entity<ClipboardView>,
    items: Arc<Vec<ClipboardRecord>>,
    selected: usize,
    query: &str,
    _current_filter: ClipboardFilter,
    history_scroll: UniformListScrollHandle,
    cx: &App,
) -> impl IntoElement {
    div().flex_1().min_h(px(0.0)).flex().flex_col().child(
        div()
            .flex_1()
            .min_h(px(0.0))
            .px(px(4.0))
            .pt(px(6.0))
            .pb(px(6.0))
            .child(history_list(
                handle.clone(),
                items,
                selected,
                query,
                history_scroll,
                cx,
            )),
    )
}

pub(super) fn search_field(query_input: Entity<InputState>, cx: &App) -> gpui::Div {
    let t = Theme::global(cx);
    div()
        .min_w(px(0.0))
        .h(px(30.0))
        .rounded(px(6.0))
        .bg(ui::glass::inset(cx))
        .border_1()
        .border_color(ui::glass::border(cx))
        .px(px(10.0))
        .flex()
        .items_center()
        .gap(px(6.0))
        .child(
            icon!(search)
                .with_size(ComponentSize::Small)
                .text_color(t.muted_foreground),
        )
        .child(
            div().flex_1().child(
                Input::new(&query_input)
                    .appearance(false)
                    .bordered(false)
                    .focus_bordered(false)
                    .h(px(28.0))
                    .text_size(px(12.0)),
            ),
        )
}

pub(super) fn preview_panel(
    selected_record: Option<ClipboardRecord>,
    preview_input: Entity<InputState>,
    wrap_enabled: bool,
    panel: Entity<ClipboardView>,
    cx: &App,
) -> impl IntoElement {
    let t = Theme::global(cx);
    // 先取 pinned，供底部操作按钮使用（item 之后会被 preview_content 消耗）。
    let item_pinned = selected_record.as_ref().map(|item| item.pinned);

    div()
        .size_full()
        .flex()
        .flex_col()
        .child(if let Some(item) = selected_record {
            let kind_label = match item.kind {
                history_store::ClipboardItemKind::Text => {
                    if !item.badge.is_empty() {
                        item.badge.clone()
                    } else {
                        String::from("文本")
                    }
                }
                history_store::ClipboardItemKind::Image => String::from("图片"),
                history_store::ClipboardItemKind::Files => {
                    let count = item.parsed_file_paths().len();
                    if count > 0 {
                        format!("{} 个文件", count)
                    } else {
                        String::from("文件")
                    }
                }
            };
            let kind_color = match item.kind {
                history_store::ClipboardItemKind::Text => match item.badge_kind() {
                    history_store::ClipboardBadgeKind::Link => t.success.into(),
                    history_store::ClipboardBadgeKind::Json => {
                        ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Blue)
                    }
                    history_store::ClipboardBadgeKind::Other => t.muted_foreground.into(),
                },
                history_store::ClipboardItemKind::Image => t.warning.into(),
                history_store::ClipboardItemKind::Files => t.danger.into(),
            };

            div()
                .size_full()
                .flex()
                .flex_col()
                .child(
                    div()
                        .flex_none()
                        .px(px(10.0))
                        .pt(px(14.0))
                        .pb(px(10.0))
                        .flex()
                        .items_center()
                        .gap(px(8.0))
                        .child(
                            div()
                                .px(px(6.0))
                                .h(px(20.0))
                                .rounded(px(4.0))
                                .bg(theme::rgba_with_alpha(kind_color, 0.12))
                                .flex()
                                .items_center()
                                .text_size(px(10.0))
                                .font_weight(gpui::FontWeight::MEDIUM)
                                .text_color(kind_color)
                                .child(kind_label),
                        )
                        .child(
                            div()
                                .text_size(px(11.0))
                                .text_color(t.muted_foreground)
                                .child(item.created_at.clone()),
                        )
                        .child(div().flex_1())
                        .child({
                            let panel_toggle = panel.clone();
                            div()
                                .id("clipboard-preview-toggle-wrap")
                                .size(px(24.0))
                                .flex_none()
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded(px(4.0))
                                .text_color(t.muted_foreground)
                                .bg(if wrap_enabled {
                                    t.secondary_active
                                } else {
                                    t.transparent
                                })
                                .hover(move |this| this.bg(t.list_hover))
                                .active(move |this| this.bg(t.secondary_active))
                                .cursor_pointer()
                                .on_click(move |_event, window, cx| {
                                    panel_toggle.update(cx, |panel, cx| {
                                        panel.toggle_preview_wrap(window, cx);
                                    });
                                })
                                .child(icon!(wrap_text).size(px(16.0)).color(t.muted_foreground))
                        })
                        .child(if item.pinned {
                            div()
                                .flex()
                                .items_center()
                                .gap(px(3.0))
                                .text_size(px(10.0))
                                .text_color(ui::accent_color(
                                    qingqi_plugin::plugin_spec::PluginAccent::Blue,
                                ))
                                .child(icon!(star).with_size(ComponentSize::Small).text_color(
                                    ui::accent_color(
                                        qingqi_plugin::plugin_spec::PluginAccent::Blue,
                                    ),
                                ))
                                .child("已置顶")
                                .into_any_element()
                        } else {
                            div().into_any_element()
                        }),
                )
                .child(
                    div()
                        .flex_1()
                        .flex_col()
                        .min_h(px(0.0))
                        .child(preview_content(item, preview_input, cx)),
                )
                .into_any_element()
        } else {
            preview_empty(cx).into_any_element()
        })
        .children(item_pinned.map(|pinned| preview_actions(pinned, panel, cx)))
}

/// 设计稿 08 底部操作区：复制回剪贴板（主操作）+ 置顶切换 + 删除。
fn preview_actions(pinned: bool, panel: Entity<ClipboardView>, cx: &App) -> gpui::Div {
    let copy_panel = panel.clone();
    let pin_panel = panel.clone();
    let delete_panel = panel.clone();

    div()
        .flex_none()
        .px(px(12.0))
        .pt(px(8.0))
        .pb(px(12.0))
        .flex()
        .items_center()
        .gap(px(8.0))
        .border_t_1()
        .border_color(ui::glass::border(cx))
        .child(
            Button::new("clipboard-copy-back")
                .label("复制回剪贴板")
                .primary()
                .on_click(move |_, _, cx| {
                    copy_panel.update(cx, |panel, cx| panel.copy_selected(cx));
                }),
        )
        .child(div().flex_1())
        .child(
            Button::new("clipboard-toggle-pin")
                .label(if pinned { "取消置顶" } else { "置顶" })
                .on_click(move |_, _, cx| {
                    pin_panel.update(cx, |panel, cx| panel.toggle_selected_pin(cx));
                }),
        )
        .child(
            Button::new("clipboard-delete")
                .label("删除")
                .danger()
                .on_click(move |_, _, cx| {
                    delete_panel.update(cx, |panel, cx| panel.delete_selected(cx));
                }),
        )
}

fn render_filter_tabs(
    handle: Entity<ClipboardView>,
    active: ClipboardFilter,
    _cx: &App,
) -> impl IntoElement {
    // 设计稿 08：筛选是"文字"Tab（激活 = 主墨加粗），走 `Segmented`（Text）。
    let filters = keyboard_filters();
    let items: Vec<SegItem> = filters
        .iter()
        .map(|filter| SegItem::new(filter.label(), filter.label()))
        .collect();
    let selected = filters
        .iter()
        .position(|filter| *filter == active)
        .unwrap_or(0);
    Segmented::new("clipboard-filter-tabs")
        .items(items)
        .selected(selected)
        .on_change(move |index, _window, cx| {
            if let Some(&filter) = filters.get(index) {
                let _ = cx.update_entity(&handle, |panel, cx| {
                    panel.set_filter_async(filter, cx);
                    cx.notify();
                });
            }
        })
}

fn history_list(
    handle: Entity<ClipboardView>,
    items: Arc<Vec<ClipboardRecord>>,
    selected: usize,
    query: &str,
    scroll: UniformListScrollHandle,
    cx: &App,
) -> impl IntoElement {
    let is_empty = items.is_empty();

    div().size_full().flex().flex_col().child(if is_empty {
        empty_state_text(query, cx, true)
    } else {
        history_virtual_list(handle, items, selected, scroll).into_any_element()
    })
}

fn history_virtual_list(
    handle: Entity<ClipboardView>,
    items: Arc<Vec<ClipboardRecord>>,
    selected: usize,
    scroll: UniformListScrollHandle,
) -> impl IntoElement {
    let item_count = items.len();
    div()
        .relative()
        .size_full()
        .child(
            uniform_list(
                "clipboard-history-list",
                item_count,
                move |range, _window, cx| {
                    let t = Theme::global(cx);
                    let fg = t.foreground;
                    let muted = t.muted_foreground;
                    let hover = t.list_hover;
                    let pop = t.popover;
                    let warn: gpui::Rgba = t.warning.into();
                    let border_color = ui::border_light(cx);
                    let list_bg = t.list;
                    let _ = cx.update_entity(&handle, |panel, cx| {
                        panel.maybe_prefetch_history(range.end, cx);
                    });
                    range
                        .map(|index| {
                            let item = items[index].clone();
                            history_row(
                                handle.clone(),
                                item,
                                index,
                                index == selected,
                                fg,
                                muted,
                                hover,
                                pop,
                                warn,
                                border_color,
                                list_bg,
                            )
                        })
                        .collect::<Vec<_>>()
                },
            )
            .track_scroll(scroll.clone())
            .size_full(),
        )
        .child(Scrollbar::vertical(&scroll).scrollbar_show(ScrollbarShow::Scrolling))
}

fn empty_state_text(query: &str, cx: &App, is_empty: bool) -> gpui::AnyElement {
    let (title, description) = if is_empty && query.trim().is_empty() {
        ("暂无剪贴板记录", "复制内容后将自动出现在这里")
    } else {
        ("没有匹配记录", "尝试其他关键词或筛选")
    };
    state_view(
        ViewState::empty("icons/clipboard.svg", title, description),
        cx,
    )
}

fn history_row(
    handle: Entity<ClipboardView>,
    item: ClipboardRecord,
    index: usize,
    selected: bool,
    foreground: gpui::Hsla,
    muted_foreground: gpui::Hsla,
    list_hover: gpui::Hsla,
    popover: gpui::Hsla,
    warning: gpui::Rgba,
    border_color: gpui::Hsla,
    list_bg: gpui::Hsla,
) -> impl IntoElement {
    let icon_color = history_item_icon_color_values(&item, warning, muted_foreground.into());
    let title = history_item_title(&item);
    let meta = history_item_meta(&item);
    let pinned = item.pinned;
    let icon_surface = if selected {
        theme::rgba_with_alpha(
            ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Blue),
            0.15,
        )
    } else {
        popover
    };
    let row_bg = if selected {
        theme::rgba_with_alpha(
            ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Blue),
            0.06,
        )
    } else {
        hsla(0.0, 0.0, 0.0, 0.0)
    };
    let pin_handle = handle.clone();
    let delete_handle = handle.clone();

    div()
        .id(("clipboard-row", item.id as u64))
        .w_full()
        .h(px(56.0))
        .flex_none()
        .p(px(6.0))
        .rounded(px(6.0))
        .bg(row_bg)
        .hover(move |style| {
            style
                .bg(if selected {
                    theme::rgba_with_alpha(
                        ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Blue),
                        0.08,
                    )
                } else {
                    list_hover
                })
                .cursor_pointer()
        })
        .on_click(move |event, window, cx| {
            let _ = cx.update_entity(&handle, |panel, cx| {
                panel.select(index, cx);
                if event.click_count() >= 2 {
                    panel.copy_selected(cx);
                }
                cx.notify();
            });
            if event.click_count() >= 2 {
                window.defer(cx, |window, _cx| window.remove_window());
            }
        })
        .flex()
        .items_center()
        .gap(px(8.0))
        .child(history_row_media_values(
            &item,
            icon_surface,
            icon_color,
            border_color,
            list_bg,
        ))
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .flex()
                .flex_col()
                .gap(px(1.0))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(4.0))
                        .child(
                            div()
                                .flex_1()
                                .min_w(px(0.0))
                                .text_size(px(12.0))
                                .line_height(px(16.0))
                                .line_clamp(1)
                                .text_color(foreground)
                                .child(title),
                        )
                        .children(pinned.then(|| {
                            icon!(star)
                                .with_size(ComponentSize::Small)
                                .text_color(ui::accent_color(
                                    qingqi_plugin::plugin_spec::PluginAccent::Blue,
                                ))
                                .into_any_element()
                        })),
                )
                .child(
                    div()
                        .text_size(px(10.0))
                        .line_height(px(13.0))
                        .text_color(muted_foreground)
                        .child(meta),
                ),
        )
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(2.0))
                .child(
                    Button::new(("clipboard-row-pin", index))
                        .icon(if pinned { icon!(star) } else { icon!(star_off) })
                        .tooltip(if pinned { "取消置顶" } else { "置顶" })
                        .ghost()
                        .with_size(ComponentSize::Small)
                        .text_color(if pinned { foreground } else { muted_foreground })
                        .on_click(move |_event, _, cx| {
                            let _ = cx.update_entity(&pin_handle, |panel, cx| {
                                panel.select(index, cx);
                                panel.toggle_selected_pin(cx);
                                cx.notify();
                            });
                            cx.stop_propagation();
                        }),
                )
                .child(
                    Button::new(("clipboard-row-delete", index))
                        .icon(icon!(trash_2))
                        .tooltip("删除")
                        .ghost()
                        .with_size(ComponentSize::Small)
                        .text_color(muted_foreground)
                        .on_click(move |_event, _, cx| {
                            let _ = cx.update_entity(&delete_handle, |panel, cx| {
                                panel.select(index, cx);
                                panel.delete_selected(cx);
                                cx.notify();
                            });
                            cx.stop_propagation();
                        }),
                ),
        )
}

fn history_row_media_values(
    item: &ClipboardRecord,
    icon_surface: gpui::Hsla,
    icon_color: gpui::Rgba,
    border_color: gpui::Hsla,
    list_bg: gpui::Hsla,
) -> impl IntoElement {
    if item.kind == history_store::ClipboardItemKind::Image {
        return div()
            .size(px(32.0))
            .flex_none()
            .rounded(px(6.0))
            .border_1()
            .border_color(border_color)
            .bg(list_bg)
            .overflow_hidden()
            .child(
                img(PathBuf::from(item.content.clone()))
                    .object_fit(ObjectFit::Cover)
                    .size_full()
                    .with_fallback(move || {
                        div()
                            .size_full()
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(ui::icon_element("icons/image.svg", icon_color, 15.0))
                            .into_any_element()
                    })
                    .into_any_element(),
            )
            .into_any_element();
    }

    // 设计稿 08：行首是 24 线性图标（不着色块），不是彩色字母徽章。
    let icon = match item.kind {
        history_store::ClipboardItemKind::Text => match item.badge_kind() {
            history_store::ClipboardBadgeKind::Link => "icons/link.svg",
            history_store::ClipboardBadgeKind::Json => "icons/json.svg",
            history_store::ClipboardBadgeKind::Other => "icons/text.svg",
        },
        history_store::ClipboardItemKind::Image => "icons/image.svg",
        history_store::ClipboardItemKind::Files => "icons/folder-network.svg",
    };
    let _ = icon_surface;
    div()
        .size(px(32.0))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .child(ui::icon_element(icon, icon_color, 15.0))
        .into_any_element()
}

fn history_item_icon_color_values(
    item: &ClipboardRecord,
    _warning: gpui::Rgba,
    muted_foreground: gpui::Rgba,
) -> gpui::Rgba {
    // 设计稿 §2 / §7：行首图标只用墨色，不进入强调色；类型靠图标形状区分。
    let _ = item;
    muted_foreground
}

fn history_item_title(item: &ClipboardRecord) -> String {
    if item.preview.is_empty() {
        return String::from("(空内容)");
    }
    item.preview.clone()
}

fn history_item_meta(item: &ClipboardRecord) -> String {
    // 设计稿 08：元信息顺序 = 类型 · 时间 · 已置顶（类型不再用行首字母徽章）。
    let mut parts = Vec::new();
    parts.push(match item.kind {
        history_store::ClipboardItemKind::Text => match item.badge_kind() {
            history_store::ClipboardBadgeKind::Link => String::from("链接"),
            history_store::ClipboardBadgeKind::Json => String::from("JSON"),
            history_store::ClipboardBadgeKind::Other => String::from("文本"),
        },
        history_store::ClipboardItemKind::Image => String::from("图片"),
        history_store::ClipboardItemKind::Files => {
            let paths = item.parsed_file_paths();
            if paths.is_empty() {
                String::from("文件")
            } else {
                format!("文件 · {} 个", paths.len())
            }
        }
    });
    parts.push(item.created_at.clone());
    if history_store::contains_sensitive(&item.content) {
        parts.push(String::from("敏感"));
    }
    if item.pinned {
        parts.push(String::from("已置顶"));
    }
    parts.join(" · ")
}

fn preview_content(
    item: ClipboardRecord,
    preview_input: Entity<InputState>,
    cx: &App,
) -> impl IntoElement {
    let t = Theme::global(cx);
    match item.kind {
        history_store::ClipboardItemKind::Image => {
            let muted = t.muted_foreground;
            div()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(
                    img(PathBuf::from(item.content))
                        .object_fit(ObjectFit::Contain)
                        .size_full()
                        .with_fallback(move || {
                            preview_unavailable("图片文件不可用", muted).into_any_element()
                        })
                        .into_any_element(),
                )
                .into_any_element()
        }
        _ => preview_text(preview_input, cx).into_any_element(),
    }
}

fn preview_text(preview_input: Entity<InputState>, cx: &App) -> impl IntoElement {
    let t = Theme::global(cx);
    div()
        .size_full()
        .pl(px(10.0))
        .pr(px(4.0))
        .pt(px(2.0))
        .pb(px(8.0))
        .text_color(t.muted_foreground)
        .child(
            Input::new(&preview_input)
                .appearance(false)
                .bordered(false)
                .focus_bordered(false)
                .h_full()
                .text_size(px(12.0)),
        )
}

fn preview_empty(cx: &App) -> impl IntoElement {
    let t = Theme::global(cx);
    div()
        .size_full()
        .flex()
        .items_center()
        .justify_center()
        .flex_col()
        .gap(px(10.0))
        .child(
            icon!(copy)
                .with_size(ComponentSize::Large)
                .text_color(t.muted_foreground),
        )
        .child(
            div()
                .text_size(px(13.0))
                .text_color(t.muted_foreground)
                .child("选择一条记录以查看详情"),
        )
        .child(
            div()
                .text_size(px(11.0))
                .text_color(t.muted_foreground)
                .child("Ctrl+C 复制 · ↑↓ 导航 · Enter 粘贴"),
        )
}

fn preview_unavailable(message: &'static str, text_color: gpui::Hsla) -> impl IntoElement {
    div()
        .size_full()
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(11.0))
        .text_color(text_color)
        .child(message)
}
