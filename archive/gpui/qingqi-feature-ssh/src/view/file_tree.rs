//! 文件树面板

use gpui::prelude::FluentBuilder;
use gpui::*;
use qingqi_ui::icon;

use super::virtual_list;
use qingqi_plugin::plugin_spec::PluginAccent;
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::ui::patterns::FilePanel;
use qingqi_ui::{theme, ui};

use crate::model::SessionId;

use super::{FileEntryRow, FileTreeViewModel};

const ACCENT: PluginAccent = PluginAccent::Cyan;
const MONO: &str = "Menlo";
const COL_SIZE: f32 = 56.0;
const COL_TIME: f32 = 96.0;
const ROW_HEIGHT: f32 = 28.0;

pub fn render_file_tree(
    tree: &FileTreeViewModel,
    session_id: Option<SessionId>,
    list_scroll: UniformListScrollHandle,
    path_input: Entity<InputState>,
    follow_terminal: bool,
    can_follow_terminal: bool,
    cx: &mut Context<super::SshView>,
) -> impl IntoElement {
    let handle = cx.entity().clone();
    let accent = ui::accent_color(ACCENT);
    let tree_key = session_id.map(|id| id.0.as_u128()).unwrap_or(0);
    let tree_id = (tree_key as u64) ^ ((tree_key >> 64) as u64);
    div()
        .id(("ssh-file-tree", tree_id))
        .w(px(360.0))
        .min_w(px(240.0))
        .max_w(px(420.0))
        .h_full()
        .min_h(px(0.0))
        .flex()
        .flex_col()
        .bg(ui::bg_surface(cx))
        .border_r_1()
        .border_color(ui::border_light(cx))
        .can_drop(|payload, _, _| payload.is::<ExternalPaths>())
        .drag_over::<ExternalPaths>(move |style, _, _, _| {
            style
                .bg(theme::rgba_with_alpha(accent, 0.08))
                .border_color(accent)
        })
        .on_drop(cx.listener(|view, paths: &ExternalPaths, _, cx| {
            view.upload_local_paths(paths.paths(), cx);
        }))
        // 骨架（路径栏 / 列头 / 列表区）由 `FilePanel` 提供，
        // 拖放与固定宽度这类"这个面板特有"的行为留在外层。
        .child(
            FilePanel::new(("ssh-file-panel", tree_id))
                .path(path_slot(path_input))
                .toolbar(render_toolbar_actions(
                    follow_terminal,
                    can_follow_terminal,
                    cx,
                ))
                .header(render_list_header(&*cx))
                .body(render_entry_list(tree, tree_id, list_scroll, handle, &*cx))
                .render(cx),
        )
}

/// 路径栏右侧的两个动作（"跟随终端" / "跳转"）。
fn render_toolbar_actions(
    follow_terminal: bool,
    can_follow_terminal: bool,
    cx: &mut Context<super::SshView>,
) -> impl IntoElement {
    let accent = ui::accent_color(ACCENT);
    let accent_soft = theme::rgba_with_alpha(accent, 0.14);
    let hover_bg = ui::bg_hover(cx);
    let hover_text = ui::text_primary(cx);

    div()
        .flex()
        .items_center()
        .gap(px(6.0))
        .when(can_follow_terminal, |el| {
            el.child(
                div()
                    .id("btn-follow-terminal")
                    .flex_shrink_0()
                    .px_2()
                    .py(px(3.0))
                    .rounded(px(5.0))
                    .text_size(px(11.0))
                    .cursor_pointer()
                    .bg(if follow_terminal {
                        accent_soft
                    } else {
                        hsla(0.0, 0.0, 0.0, 0.0)
                    })
                    .text_color(if follow_terminal {
                        accent
                    } else {
                        ui::text_secondary(cx).into()
                    })
                    .hover(move |s| s.bg(hover_bg))
                    .on_click(cx.listener(|view, _: &ClickEvent, _w, cx| {
                        view.toggle_follow_terminal(cx);
                    }))
                    .child("跟随终端"),
            )
        })
        .child(
            div()
                .id("btn-jump-path")
                .flex_shrink_0()
                .px_2()
                .py(px(3.0))
                .rounded(px(5.0))
                .text_size(px(11.0))
                .text_color(ui::text_secondary(cx))
                .cursor_pointer()
                .hover(move |s| s.bg(hover_bg).text_color(hover_text))
                .on_click(cx.listener(|view, _: &ClickEvent, _w, cx| {
                    view.jump_to_path_in_input(cx);
                }))
                .child("跳转"),
        )
}

fn path_slot(path_input: Entity<InputState>) -> impl IntoElement {
    let focus_target = path_input.clone();
    div()
        .id("file-path-input")
        .flex_1()
        .min_w(px(0.0))
        .h(px(24.0))
        .flex()
        .items_center()
        .cursor_text()
        .on_mouse_down(MouseButton::Left, move |_, window, cx| {
            cx.stop_propagation();
            window.focus(&focus_target.read(cx).focus_handle(cx));
        })
        .child(Input::new(&path_input))
}

fn render_list_header(cx: &App) -> impl IntoElement {
    let header_bg = theme::rgba_with_alpha(ui::text_tertiary(cx).into(), 0.06);
    div()
        .w_full()
        .h(px(26.0))
        .flex()
        .items_center()
        .justify_between()
        .px_3()
        .bg(header_bg)
        .border_b_1()
        .border_color(ui::border_light(cx))
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .text_size(px(10.0))
                .font_weight(FontWeight::MEDIUM)
                .text_color(ui::text_tertiary(cx))
                .child("名称"),
        )
        .child(meta_group_header(cx))
}

fn meta_group_header(cx: &App) -> impl IntoElement {
    div()
        .flex_shrink_0()
        .flex()
        .items_center()
        .child(meta_header("大小", COL_SIZE, cx))
        .child(meta_header("修改时间", COL_TIME, cx))
}

fn meta_header(label: &'static str, width: f32, cx: &App) -> impl IntoElement {
    div()
        .w(px(width))
        .flex_shrink_0()
        .flex()
        .justify_end()
        .text_size(px(10.0))
        .font_weight(FontWeight::MEDIUM)
        .font_family(MONO)
        .text_color(ui::text_tertiary(cx))
        .child(label)
}

fn render_entry_list(
    tree: &FileTreeViewModel,
    tree_id: u64,
    list_scroll: UniformListScrollHandle,
    handle: Entity<super::SshView>,
    cx: &App,
) -> impl IntoElement {
    if tree.entries.is_empty() {
        return file_list_shell(
            handle,
            div()
                .flex_1()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .px(px(16.0))
                .child(
                    div()
                        .text_size(px(12.0))
                        .text_color(ui::text_tertiary(cx))
                        .child(if tree.current_path.is_empty() {
                            "连接后显示远程文件，可拖入本地文件上传".to_string()
                        } else {
                            "目录为空，可拖入本地文件上传".to_string()
                        }),
                ),
        )
        .into_any_element();
    }

    let count = tree.entries.len();
    let entries: Vec<FileEntryRow> = tree.entries.clone();
    let list_handle = handle.clone();

    file_list_shell(
        handle,
        virtual_list::vertical(
            ("ssh-file-list", tree_id),
            count,
            list_scroll,
            move |range, _window, cx| {
                range
                    .clone()
                    .map(|i| file_row(&entries[i], i, list_handle.clone(), cx))
                    .collect()
            },
        ),
    )
    .into_any_element()
}

/// 文件列表唯一右键菜单入口，避免父子元素重复挂载导致菜单叠影。
///
/// 菜单内容与位置都写进视图状态，由 `SshView::build_layers` 统一声明；
/// 行内的右键处理器会 `stop_propagation`，所以点中行时这里不会触发。
fn file_list_shell(handle: Entity<super::SshView>, child: impl IntoElement) -> impl IntoElement {
    div()
        .id("ssh-file-list-area")
        .flex_1()
        .min_h(px(0.0))
        .on_mouse_down(MouseButton::Right, {
            let h = handle.clone();
            move |event: &MouseDownEvent, _, cx| {
                let position = event.position;
                h.update(cx, |view, cx| {
                    view.open_file_context_menu(None, position, cx);
                });
            }
        })
        .child(child)
}

fn file_row(
    entry: &FileEntryRow,
    index: usize,
    handle: Entity<super::SshView>,
    cx: &App,
) -> AnyElement {
    let is_parent = entry.is_parent;
    let is_dir = entry.is_dir;
    let is_selected = entry.is_selected;
    let entry_for_click = entry.clone();
    let entry_for_menu = entry.clone();
    let h = handle.clone();
    let h_select = handle.clone();
    let hover_bg = ui::bg_hover(cx);

    div()
        .id(("ssh-file", index as u64))
        .w_full()
        .h(px(ROW_HEIGHT))
        .flex()
        .items_center()
        .justify_between()
        .px_3()
        .text_size(px(12.0))
        .cursor_pointer()
        .border_b_1()
        .border_color(theme::rgba_with_alpha(ui::text_tertiary(cx).into(), 0.08))
        .bg(if is_selected {
            theme::rgba_with_alpha(ui::accent_color(ACCENT), 0.10)
        } else {
            hsla(0.0, 0.0, 0.0, 0.0)
        })
        .hover(move |s| if !is_selected { s.bg(hover_bg) } else { s })
        .on_mouse_down(MouseButton::Right, {
            let entry = entry_for_menu.clone();
            let h = handle.clone();
            move |event: &MouseDownEvent, _, cx| {
                let position = event.position;
                h.update(cx, |view, cx| {
                    view.open_file_context_menu(Some(entry.clone()), position, cx);
                });
                cx.stop_propagation();
            }
        })
        .on_click({
            let entry = entry_for_click.clone();
            let h_select_click = h_select.clone();
            move |event: &ClickEvent, _: &mut Window, cx: &mut App| {
                if event.click_count() >= 2 {
                    h.update(cx, |view, cx| {
                        view.open_file_entry(&entry, cx);
                    });
                } else if event.click_count() == 1 {
                    h_select_click.update(cx, |view, cx| {
                        view.select_file_entry(&entry, cx);
                    });
                }
            }
        })
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .flex()
                .items_center()
                .gap(px(6.0))
                .child(if is_parent {
                    icon!(chevron_left)
                        .size(px(14.0))
                        .text_color(ui::text_secondary(cx))
                        .into_any_element()
                } else if is_dir {
                    icon!(folder)
                        .size(px(14.0))
                        .text_color(hsla(0.12, 0.7, 0.5, 1.0))
                        .into_any_element()
                } else {
                    icon!(file)
                        .size(px(14.0))
                        .text_color(ui::text_tertiary(cx))
                        .into_any_element()
                })
                .child(
                    div()
                        .flex_1()
                        .min_w(px(0.0))
                        .truncate()
                        .text_align(TextAlign::Left)
                        .font_weight(if is_parent {
                            FontWeight::MEDIUM
                        } else {
                            FontWeight::NORMAL
                        })
                        .text_color(if is_dir || is_parent {
                            ui::text_primary(cx)
                        } else {
                            ui::text_secondary(cx)
                        })
                        .child(entry.name.clone()),
                ),
        )
        .child(meta_group_cells(
            if is_parent { "" } else { &entry.size_text },
            if is_parent { "" } else { &entry.modified_text },
            cx,
        ))
        .into_any_element()
}

fn meta_group_cells(size: &str, modified: &str, cx: &App) -> impl IntoElement {
    div()
        .flex_shrink_0()
        .flex()
        .items_center()
        .child(meta_cell(size, COL_SIZE, cx))
        .child(meta_cell(modified, COL_TIME, cx))
}

fn meta_cell(text: &str, width: f32, cx: &App) -> impl IntoElement {
    div()
        .w(px(width))
        .flex_shrink_0()
        .flex()
        .justify_end()
        .text_size(px(10.0))
        .font_family(MONO)
        .text_color(ui::text_tertiary(cx))
        .child(text.to_string())
}
