//! 集合树右键菜单（`qingqi_ui::layer::Menu`）。
//!
//! 此前是 376 行手写 `absolute + 假遮罩 + 逐项 div`；位置靠 `(f32, f32)` 手算、
//! 遮罩用 `transparent_black()` 铺满全窗。现在只声明「条目 + 锚点」，
//! 层级、遮罩、点外部关闭全部交给窗口根的 `layer_host`。

use super::collection_tree::MenuKind;
use crate::view::ApiDebuggerView;
use gpui::{App, Entity, Pixels, Point, px};
use qingqi_ui::layer::{Menu, MenuItem};

/// 右键菜单内容（位置由调用方给的鼠标坐标决定）。
pub fn collection_menu(
    view: Entity<ApiDebuggerView>,
    position: Point<Pixels>,
    title: String,
    node_id: String,
    kind: MenuKind,
) -> Menu {
    let dismiss = view.clone();
    Menu::at("api-collection-menu", position)
        .width(px(210.0))
        .header(title)
        .children(build_items(view, kind, node_id))
        .on_dismiss(move |_, cx| {
            dismiss.update(cx, |view, _cx| view.close_collection_menu());
        })
}

/// `Menu` 没有 `children`，用扩展 trait 保持条目表的可读性。
trait MenuItemsExt {
    fn children(self, items: Vec<MenuRow>) -> Self;
}

enum MenuRow {
    Item(MenuItem),
    Divider,
}

impl MenuItemsExt for Menu {
    fn children(mut self, rows: Vec<MenuRow>) -> Self {
        for row in rows {
            self = match row {
                MenuRow::Item(item) => self.item(item),
                MenuRow::Divider => self.divider(),
            };
        }
        self
    }
}

fn build_items(view: Entity<ApiDebuggerView>, kind: MenuKind, node_id: String) -> Vec<MenuRow> {
    match kind {
        MenuKind::Folder => folder_menu_items(view, node_id),
        MenuKind::Request => request_menu_items(view, node_id),
        MenuKind::Scenario => scenario_menu_items(view),
    }
}

fn folder_menu_items(view: Entity<ApiDebuggerView>, _node_id: String) -> Vec<MenuRow> {
    vec![
        item("新建文件夹", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.create_new_folder());
            }
        }),
        item("新建接口", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.create_new_endpoint());
            }
        }),
        MenuRow::Divider,
        item("导入 cURL", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.show_curl_import = true);
            }
        }),
        item("导入 OpenAPI", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.import_openapi_file());
            }
        }),
        item("导入 Postman", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.import_postman_file());
            }
        }),
        item("导出为 OpenAPI", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.export_openapi());
            }
        }),
        MenuRow::Divider,
        item("重命名", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, cx| view.open_rename(cx));
            }
        }),
        MenuRow::Divider,
        item("删除", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.delete_selected_collection_item());
            }
        }),
    ]
}

fn request_menu_items(view: Entity<ApiDebuggerView>, node_id: String) -> Vec<MenuRow> {
    vec![
        item("新建用例", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.create_new_case());
            }
        }),
        MenuRow::Divider,
        item("复制路径", {
            let view = view.clone();
            move |_, _, cx| {
                copy_path(&view, &node_id, cx);
            }
        }),
        MenuRow::Divider,
        item("重命名", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, cx| view.open_rename(cx));
            }
        }),
        MenuRow::Divider,
        item("删除", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.delete_selected_collection_item());
            }
        }),
    ]
}

fn scenario_menu_items(view: Entity<ApiDebuggerView>) -> Vec<MenuRow> {
    vec![
        item("重命名", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, cx| view.open_rename(cx));
            }
        }),
        MenuRow::Divider,
        item("删除", {
            let view = view.clone();
            move |_, _, cx| {
                view.update(cx, |view, _cx| view.delete_selected_collection_item());
            }
        }),
    ]
}

fn copy_path(view: &Entity<ApiDebuggerView>, node_id: &str, cx: &mut App) {
    let url = if node_id.is_empty() {
        None
    } else {
        view.read(cx)
            .service
            .get_collection_node(node_id)
            .ok()
            .flatten()
            .map(|node| node.url)
    };
    let notice = match url {
        Some(url) => {
            cx.write_to_clipboard(gpui::ClipboardItem::new_string(url.clone()));
            format!("已复制: {url}")
        }
        None => String::from("接口未找到"),
    };
    let view = view.clone();
    view.update(cx, |view, _cx| {
        view.notice = notice;
        view.close_collection_menu();
    });
}

fn item(
    label: &'static str,
    on_click: impl Fn(&gpui::ClickEvent, &mut gpui::Window, &mut App) + 'static,
) -> MenuRow {
    MenuRow::Item(MenuItem::new(label).on_click(on_click))
}
