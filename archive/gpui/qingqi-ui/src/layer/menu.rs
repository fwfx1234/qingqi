//! 菜单——**基于 [`Popover`] 的面板模板**：右键菜单与下拉菜单共用一套。
//!
//! 层语义（锚定定位、`Backdrop::Catcher`、焦点陷阱）由 `Popover` 提供，
//! 本类型只负责内部结构（28px 行高 / 分隔线 / 分组标题 / 图标 / 快捷键）。
//!
//! 替代此前并存的四套实现：`layer/context_menu.rs`（空实现）、
//! api-debugger 的 `components/context_menu.rs`（230 宽 / 透明 backdrop）、
//! `components/dropdown.rs`（下拉列表）、`widgets::DropdownMenu`（只是 flex 容器）。

use std::rc::Rc;

use gpui::{
    App, ClickEvent, InteractiveElement, IntoElement, ParentElement, Pixels, SharedString,
    StatefulInteractiveElement, Styled, Window, div, px,
};
use qingqi_plugin::layer::{Anchor, Backdrop, DismissHandler, Layer};

use super::popover::{Popover, Surface};
use crate::token::{FONT_BODY, FONT_CAPTION, RADIUS_CONTROL};
use crate::ui;

/// 菜单项。
pub struct MenuItem {
    label: SharedString,
    icon: Option<SharedString>,
    shortcut: Option<SharedString>,
    disabled: bool,
    danger: bool,
    on_click: Option<ClickHandler>,
}

impl MenuItem {
    pub fn new(label: impl Into<SharedString>) -> Self {
        Self {
            label: label.into(),
            icon: None,
            shortcut: None,
            disabled: false,
            danger: false,
            on_click: None,
        }
    }

    /// 图标：`icons/*.svg` 路径或 lucide 名（同 `ui::icon_element`）。
    pub fn icon(mut self, icon: impl Into<SharedString>) -> Self {
        self.icon = Some(icon.into());
        self
    }

    pub fn shortcut(mut self, shortcut: impl Into<SharedString>) -> Self {
        self.shortcut = Some(shortcut.into());
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    pub fn danger(mut self, danger: bool) -> Self {
        self.danger = danger;
        self
    }

    pub fn on_click(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Rc::new(f));
        self
    }
}

enum MenuEntry {
    Item(MenuItem),
    Option(MenuOption),
    Divider,
    Header(SharedString),
}

type ClickHandler = Rc<dyn Fn(&gpui::ClickEvent, &mut Window, &mut App)>;
type SelectHandler = Rc<dyn Fn(&mut Window, &mut App)>;

/// 一行**自定义内容**的菜单项（方法徽章、环境条目这类纯 label 表达不了的行）。
///
/// 不需要图标/快捷键的普通文本菜单请用 [`MenuItem`]；这里只负责"内容自己画"。
pub struct MenuOption {
    content: gpui::AnyElement,
    active: bool,
    on_select: Option<SelectHandler>,
}

impl MenuOption {
    pub fn new(content: impl IntoElement) -> Self {
        Self {
            content: content.into_any_element(),
            active: false,
            on_select: None,
        }
    }

    /// 当前选中项：底色强调，但不吃 hover 效果。
    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    pub fn on_select(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_select = Some(Rc::new(f));
        self
    }
}

/// 把一组 [`MenuOption`] 渲染成连续的菜单行（只画行，不画面板）。
///
/// 面板由宿主提供：放进 [`Menu`] 用 [`Menu::option`]，
/// 放进 [`crate::layer::Popover`] 用 `Popover::content(option_list(..))`。
pub fn option_list(options: Vec<MenuOption>, cx: &App) -> gpui::AnyElement {
    let mut column = div().flex().flex_col().gap(px(2.0));
    for (index, option) in options.into_iter().enumerate() {
        column = column.child(option_row(option, index, cx));
    }
    column.into_any_element()
}

fn option_row(option: MenuOption, index: usize, cx: &App) -> gpui::Stateful<gpui::Div> {
    let t = crate::token::tokens(cx);
    let active_bg = t.surface_hover;
    let hover_bg = t.surface_hover;
    let mut row = div()
        .id(("menu-option", index))
        .flex_none()
        .px(px(8.0))
        .py(px(5.0))
        .rounded(px(RADIUS_CONTROL))
        .child(option.content);
    if option.active {
        row = row.bg(active_bg);
    }
    if let Some(handler) = option.on_select {
        row = row
            .cursor_pointer()
            .hover(move |style| style.bg(hover_bg))
            .on_click(move |_, window, cx| handler(window, cx));
    }
    row
}

/// 一个菜单浮层。
pub struct Menu {
    id: SharedString,
    anchor: Anchor,
    width: Pixels,
    entries: Vec<MenuEntry>,
    on_dismiss: Option<DismissHandler>,
}

impl Menu {
    /// 鼠标位置（右键菜单 / 点击下拉）。
    pub fn at(id: impl Into<SharedString>, position: gpui::Point<Pixels>) -> Self {
        Self::with_anchor(id, Anchor::Point(position))
    }

    /// 触发器正下方，左对齐（下拉）。
    pub fn anchor_to(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::with_anchor(id, Anchor::Below(bounds))
    }

    /// 触发器正下方，右对齐（右栏溢出菜单）。
    pub fn anchor_to_end(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::with_anchor(id, Anchor::BelowEnd(bounds))
    }

    /// 触发器正上方（底部工具栏）。
    pub fn above(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::with_anchor(id, Anchor::Above(bounds))
    }

    fn with_anchor(id: impl Into<SharedString>, anchor: Anchor) -> Self {
        Self {
            id: id.into(),
            anchor,
            width: px(180.0),
            entries: Vec::new(),
            on_dismiss: None,
        }
    }

    pub fn width(mut self, width: Pixels) -> Self {
        self.width = width;
        self
    }

    pub fn item(mut self, item: MenuItem) -> Self {
        self.entries.push(MenuEntry::Item(item));
        self
    }

    /// 自定义内容的行（见 [`MenuOption`]）。
    pub fn option(mut self, option: MenuOption) -> Self {
        self.entries.push(MenuEntry::Option(option));
        self
    }

    pub fn divider(mut self) -> Self {
        self.entries.push(MenuEntry::Divider);
        self
    }

    pub fn header(mut self, title: impl Into<SharedString>) -> Self {
        self.entries.push(MenuEntry::Header(title.into()));
        self
    }

    /// 关闭回调：点外部 / Esc 时触发，调用方在这里把"菜单开着的标志"清掉。
    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    fn build_body(self, cx: &App) -> gpui::AnyElement {
        let t = crate::token::tokens(cx);
        let mut panel = div().flex().flex_col().gap(px(2.0));

        for (index, entry) in self.entries.into_iter().enumerate() {
            match entry {
                MenuEntry::Divider => {
                    panel = panel.child(
                        div()
                            .h(px(1.0))
                            .my(px(2.0))
                            .mx(px(4.0))
                            .flex_none()
                            .bg(t.border),
                    );
                }
                MenuEntry::Header(title) => {
                    panel = panel.child(
                        div()
                            .h(px(22.0))
                            .flex_none()
                            .px(px(8.0))
                            .flex()
                            .items_center()
                            .text_size(px(FONT_CAPTION))
                            .text_color(t.muted_foreground)
                            .child(title),
                    );
                }
                MenuEntry::Option(option) => {
                    panel = panel.child(option_row(option, index, cx));
                }
                MenuEntry::Item(item) => {
                    let disabled = item.disabled || item.on_click.is_none();
                    let text_color = if disabled {
                        t.foreground_disabled
                    } else if item.danger {
                        t.danger
                    } else {
                        t.foreground
                    };
                    let icon_tint = text_color;
                    let hover_bg = t.surface_hover;

                    let mut row = div()
                        .id(("menu-item", index))
                        .h(px(28.0))
                        .flex_none()
                        .px(px(8.0))
                        .rounded(px(RADIUS_CONTROL))
                        .flex()
                        .items_center()
                        .gap(px(8.0))
                        .text_size(px(FONT_BODY))
                        .text_color(text_color);

                    if let Some(icon) = item.icon.clone() {
                        row = row.child(div().size(px(16.0)).flex_none().child(ui::icon_element(
                            icon.as_ref(),
                            icon_tint.into(),
                            16.0,
                        )));
                    }
                    row = row.child(div().flex_1().min_w(px(0.0)).truncate().child(item.label));
                    if let Some(shortcut) = item.shortcut {
                        row = row.child(
                            div()
                                .flex_none()
                                .text_size(px(FONT_CAPTION))
                                .text_color(t.foreground_placeholder)
                                .child(shortcut),
                        );
                    }

                    if !disabled {
                        if let Some(handler) = item.on_click {
                            row = row
                                .cursor_pointer()
                                .hover(move |style| style.bg(hover_bg))
                                .on_click(move |event, window, cx| handler(event, window, cx));
                        }
                    } else {
                        row = row.opacity(0.5);
                    }

                    panel = panel.child(row);
                }
            }
        }

        panel.into_any_element()
    }
}

impl From<Menu> for Layer {
    fn from(menu: Menu) -> Self {
        let id = menu.id.clone();
        let anchor = menu.anchor;
        let width = menu.width;
        let on_dismiss = menu.on_dismiss.clone();

        let mut popover = Popover::new(id, anchor)
            .surface(Surface::Floating)
            .padding(px(4.0))
            .width(width)
            .backdrop(Backdrop::Catcher)
            .trap_focus(true)
            .dismiss_on_outside(true)
            .content_with(move |cx| menu.build_body(cx));

        if let Some(dismiss) = on_dismiss {
            popover = popover.on_dismiss(move |window, cx| dismiss(window, cx));
        }
        popover.into()
    }
}

/// 让调用方读 `MenuItem` 里的字段做自定义行（如带开关的菜单项）。
impl MenuItem {
    pub fn label(&self) -> &SharedString {
        &self.label
    }

    pub fn with_checked(self, checked: bool) -> Self {
        // 勾选态用图标位表达，避免再加一套视觉。
        if checked {
            self.icon(gpui_icon_check())
        } else {
            self
        }
    }
}

fn gpui_icon_check() -> &'static str {
    "check"
}

/// 菜单面板的统一内边距常量，供调用方对齐自绘行。
pub const MENU_ROW_HEIGHT: f32 = 28.0;
