//! 文件面板（FilePanel）：面包屑 + 路径栏 + 列头 + 列表区骨架。
//!
//! 只给**骨架**，列表内容（虚拟列表、拖拽、右键菜单）由调用方塞进 `body`。
//! 之所以要抽出来：路径栏高度、面包屑层级缩进、列头的底色与分隔线，
//! 在 ssh / download-manager / 系统设置三处都要一致，但原先各写一遍。
//!
//! ```ignore
//! FilePanel::new(("ssh-file-tree", id))
//!     .crumbs(vec![
//!         Crumb::new("/", 0).on_click(goto_root),
//!         Crumb::new("home", 1).on_click(goto_home),
//!     ])
//!     .path(Input::new(&path_input))
//!     .toolbar(div().child("跟随终端"))
//!     .header(header_row)
//!     .body(virtual_list)
//!     .render(cx)
//! ```

use std::rc::Rc;

use gpui::InteractiveElement as _;
use gpui::StatefulInteractiveElement as _;

use gpui::{
    AnyElement, App, ClickEvent, Div, ElementId, IntoElement, ParentElement, SharedString,
    Stateful, Styled, Window, div, px,
};

use crate::theme;
use crate::ui;

/// 路径栏高度。
pub const PATH_BAR_HEIGHT: f32 = 36.0;
/// 面包屑行高度。
pub const CRUMB_ROW_HEIGHT: f32 = 26.0;
/// 列头高度（与 `table_header` 一致）。
pub const FILE_HEADER_HEIGHT: f32 = 26.0;

type ClickHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// 面包屑的一节。`depth` 只用于缩进提示（0 为根）。
pub struct Crumb {
    label: SharedString,
    depth: usize,
    on_click: Option<ClickHandler>,
}

impl Crumb {
    pub fn new(label: impl Into<SharedString>, depth: usize) -> Self {
        Self {
            label: label.into(),
            depth,
            on_click: None,
        }
    }

    /// 给了回调才可点；没给就是纯文本（末尾那一节通常不给）。
    pub fn on_click(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_click = Some(Rc::new(handler));
        self
    }

    fn render(&self, is_last: bool, cx: &App) -> AnyElement {
        let label = self.label.clone();
        let base = div()
            .flex_none()
            .px(px(4.0))
            .py(px(1.0))
            .rounded(px(4.0))
            .text_size(px(11.0))
            .text_color(if is_last {
                ui::text_primary(cx)
            } else {
                ui::text_secondary(cx)
            })
            .child(label);

        match self.on_click.as_ref() {
            Some(handler) => {
                let handler = handler.clone();
                let hover_bg = ui::bg_hover(cx);
                let hover_text = ui::text_primary(cx);
                base.id(("file-crumb", self.depth as u64))
                    .cursor_pointer()
                    .hover(move |s| s.bg(hover_bg).text_color(hover_text))
                    .on_click(move |event, window, cx| handler(event, window, cx))
                    .into_any_element()
            }
            None => base.into_any_element(),
        }
    }
}

/// 文件面板骨架。
pub struct FilePanel {
    id: ElementId,
    crumbs: Vec<Crumb>,
    path: Option<AnyElement>,
    toolbar: Option<AnyElement>,
    header: Option<AnyElement>,
    body: Option<AnyElement>,
}

impl FilePanel {
    pub fn new(id: impl Into<ElementId>) -> Self {
        Self {
            id: id.into(),
            crumbs: Vec::new(),
            path: None,
            toolbar: None,
            header: None,
            body: None,
        }
    }

    pub fn crumbs(mut self, crumbs: Vec<Crumb>) -> Self {
        self.crumbs = crumbs;
        self
    }

    /// 路径输入框（放了它就不再单独渲染面包屑行）。
    pub fn path(mut self, element: impl IntoElement) -> Self {
        self.path = Some(element.into_any_element());
        self
    }

    /// 路径栏右侧的动作区（"跟随终端"、"跳转"…）。
    pub fn toolbar(mut self, element: impl IntoElement) -> Self {
        self.toolbar = Some(element.into_any_element());
        self
    }

    /// 列头（名称 / 大小 / 修改时间）。
    pub fn header(mut self, element: impl IntoElement) -> Self {
        self.header = Some(element.into_any_element());
        self
    }

    /// 列表区。自己负责滚动，这里只保证 `flex_1 + min_h(0)`。
    pub fn body(mut self, element: impl IntoElement) -> Self {
        self.body = Some(element.into_any_element());
        self
    }

    pub fn render(self, cx: &App) -> Stateful<Div> {
        let has_crumbs = !self.crumbs.is_empty();
        let mut root = div()
            .id(self.id)
            .w_full()
            .h_full()
            .min_h(px(0.0))
            .flex()
            .flex_col()
            .bg(ui::bg_surface(cx));

        if let Some(path) = self.path {
            root = root.child(path_bar(path, self.toolbar, cx));
        } else if has_crumbs || self.toolbar.is_some() {
            root = root.child(crumb_bar(&self.crumbs, self.toolbar, cx));
        }

        if let Some(header) = self.header {
            root = root.child(header);
        }

        if let Some(body) = self.body {
            root = root.child(div().flex_1().min_h(px(0.0)).w_full().child(body));
        }

        root
    }
}

/// 面包屑 + 动作区一行。
fn crumb_bar(crumbs: &[Crumb], toolbar: Option<AnyElement>, cx: &App) -> Div {
    let last = crumbs.len().saturating_sub(1);
    let mut row = div()
        .w_full()
        .h(px(CRUMB_ROW_HEIGHT))
        .flex_shrink_0()
        .flex()
        .items_center()
        .gap(px(2.0))
        .px_3()
        .border_b_1()
        .border_color(ui::border_light(cx));

    for (index, crumb) in crumbs.iter().enumerate() {
        if index > 0 {
            row = row.child(
                div()
                    .flex_none()
                    .text_size(px(11.0))
                    .text_color(ui::text_tertiary(cx))
                    .child("/"),
            );
        }
        row = row.child(crumb.render(index == last, cx));
    }

    row = row.child(div().flex_1());
    if let Some(toolbar) = toolbar {
        row = row.child(
            div()
                .flex_none()
                .flex()
                .items_center()
                .gap(px(4.0))
                .child(toolbar),
        );
    }
    row
}

/// 路径输入框 + 动作区一行。
fn path_bar(path: AnyElement, toolbar: Option<AnyElement>, cx: &App) -> Div {
    let mut row = div()
        .w_full()
        .h(px(PATH_BAR_HEIGHT))
        .flex_shrink_0()
        .flex()
        .items_center()
        .gap(px(6.0))
        .px_3()
        .border_b_1()
        .border_color(ui::border_light(cx));

    row = row.child(div().flex_1().min_w(px(0.0)).child(path));
    if let Some(toolbar) = toolbar {
        row = row.child(
            div()
                .flex_none()
                .flex()
                .items_center()
                .gap(px(4.0))
                .text_size(px(11.0))
                .text_color(ui::text_secondary(cx))
                .child(toolbar),
        );
    }
    row
}

/// 列头底纹（名称 / 大小 / 时间 共用）。
pub fn file_header_bar(children: impl IntoElement, cx: &App) -> Div {
    div()
        .w_full()
        .h(px(FILE_HEADER_HEIGHT))
        .flex_shrink_0()
        .flex()
        .items_center()
        .justify_between()
        .px_3()
        .bg(theme::rgba_with_alpha(ui::text_tertiary(cx).into(), 0.06))
        .border_b_1()
        .border_color(ui::border_light(cx))
        .child(children)
}

/// `file_panel(crumbs, toolbar, list, cx)` 函数式写法。
pub fn file_panel(
    id: impl Into<ElementId>,
    crumbs: Vec<Crumb>,
    toolbar: impl IntoElement,
    list: impl IntoElement,
    cx: &App,
) -> Stateful<Div> {
    FilePanel::new(id)
        .crumbs(crumbs)
        .toolbar(toolbar)
        .body(list)
        .render(cx)
}
