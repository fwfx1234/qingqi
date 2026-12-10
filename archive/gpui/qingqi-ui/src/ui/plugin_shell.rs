//! 插件统一外壳（PluginShell）
//!
//! 设计依据：`docs/design/README.md` §3 度量 / §6 各界面结构。
//!
//! 骨架：`标题栏 44` / `内容区` / `状态栏 26`，13 个插件统一。
//! - 标题栏承载：交通灯占位（macOS）、图标、标题、右侧操作。
//! - 状态栏承载：左侧数量/状态，右侧当前可用快捷键。
//! - 窗口内面板一律实底，不套玻璃（玻璃只用于启动器与内联工具）。

use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, MouseButton, ParentElement, SharedString,
    Styled, WindowControlArea, div, prelude::FluentBuilder, px,
};

use crate::components::theme::ActiveTheme;
use crate::token::{FONT_BODY, FONT_CAPTION, FONT_SMALL, STATUS_BAR_HEIGHT, TITLE_BAR_HEIGHT};
use crate::{theme, ui};

/// macOS 原生交通灯占位宽度（与 `ui::traffic_light` 保持一致）。
pub const TRAFFIC_LIGHT_WIDTH: f32 = 86.0;

/// 外壳配置。
#[derive(Clone, Debug)]
pub struct PluginShellConfig {
    pub title: SharedString,
    /// 插件图标资源路径（如 `icons/clipboard.svg`）。
    pub icon: Option<SharedString>,
    pub status_left: Option<SharedString>,
    pub status_right: Option<SharedString>,
    pub show_status_bar: bool,
}

impl PluginShellConfig {
    pub fn new(title: impl Into<SharedString>) -> Self {
        Self {
            title: title.into(),
            icon: None,
            status_left: None,
            status_right: None,
            show_status_bar: true,
        }
    }

    pub fn icon(mut self, icon: impl Into<SharedString>) -> Self {
        self.icon = Some(icon.into());
        self
    }

    pub fn status_left(mut self, text: impl Into<SharedString>) -> Self {
        self.status_left = Some(text.into());
        self
    }

    pub fn status_right(mut self, text: impl Into<SharedString>) -> Self {
        self.status_right = Some(text.into());
        self
    }

    pub fn hide_status_bar(mut self) -> Self {
        self.show_status_bar = false;
        self
    }
}

/// 标题栏：`44` 高，左侧交通灯占位 + 图标 + 标题，右侧操作区。
///
/// `actions` 按传入顺序排在右侧；拖动、双击缩放由中间弹性区承担。
pub fn plugin_title_bar(
    config: &PluginShellConfig,
    actions: Vec<AnyElement>,
    cx: &App,
) -> gpui::Div {
    let t = cx.theme();

    let mut leading = div().flex().items_center().gap(px(8.0)).flex_none();
    if let Some(icon) = config.icon.clone() {
        leading = leading.child(qingqi_ui_icon(icon.as_ref(), t.foreground.into(), 16.0));
    }
    leading = leading.child(
        div()
            .text_size(px(FONT_BODY))
            .font_weight(gpui::FontWeight::MEDIUM)
            .text_color(t.foreground)
            .whitespace_nowrap()
            .child(config.title.clone()),
    );

    div()
        .h(px(TITLE_BAR_HEIGHT))
        .flex_none()
        .w_full()
        .flex()
        .items_center()
        // 设计稿 05/07/08：标题栏底色比内容区深一档（rail #F3F0EA）。
        .bg(t.sidebar)
        .border_b_1()
        .border_color(t.border)
        .child(if cfg!(target_os = "macos") {
            ui::traffic_light::macos_traffic_lights().into_any_element()
        } else {
            div().w(px(12.0)).flex_none().into_any_element()
        })
        .child(leading)
        .child(title_drag_area())
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(12.0))
                .flex_none()
                .pr(px(16.0))
                .children(actions),
        )
        .children((!cfg!(target_os = "macos")).then(|| ui::window_control_buttons(cx)))
}

/// 状态栏：`26` 高，左数量/状态，右快捷键。
pub fn plugin_status_bar(
    left: Option<SharedString>,
    right: Option<SharedString>,
    cx: &App,
) -> gpui::Div {
    let t = cx.theme();
    let mut bar = div()
        .h(px(STATUS_BAR_HEIGHT))
        .flex_none()
        .w_full()
        .flex()
        .items_center()
        .justify_between()
        .gap(px(12.0))
        .px(px(16.0))
        .bg(t.background)
        .border_t_1()
        .border_color(t.border)
        .text_size(px(FONT_CAPTION))
        .text_color(t.foreground_placeholder);

    bar = bar.child(
        div()
            .min_w(px(0.0))
            .truncate()
            .child(left.unwrap_or_default()),
    );
    bar.child(div().flex_none().child(right.unwrap_or_default()))
}

/// 外壳：标题栏 + 内容 + 状态栏。
pub fn plugin_shell(
    config: PluginShellConfig,
    actions: Vec<AnyElement>,
    content: AnyElement,
    cx: &App,
) -> AnyElement {
    let t = cx.theme();
    let title_bar = plugin_title_bar(&config, actions, cx);
    let show_status_bar = config.show_status_bar;

    div()
        .size_full()
        .flex()
        .flex_col()
        .overflow_hidden()
        .bg(t.background)
        .font_family(ui::font_ui())
        .text_color(t.foreground)
        .child(title_bar)
        .child(
            div()
                .flex_1()
                .min_h(px(0.0))
                .w_full()
                .overflow_hidden()
                .child(content),
        )
        .when(show_status_bar, |this| {
            this.child(plugin_status_bar(
                config.status_left.clone(),
                config.status_right.clone(),
                cx,
            ))
        })
        .into_any_element()
}

/// 标题栏右侧文字操作（次级，墨色第二档）。
pub fn title_action(
    id: &'static str,
    label: impl Into<SharedString>,
    cx: &App,
) -> impl IntoElement {
    let t = cx.theme();
    let hover = t.surface_hover;
    div()
        .id(id)
        .h(px(24.0))
        .flex_none()
        .flex()
        .items_center()
        .px(px(8.0))
        .rounded(px(crate::token::RADIUS_CONTROL))
        .text_size(px(FONT_SMALL))
        .text_color(t.muted_foreground)
        .cursor_pointer()
        .hover(move |style| style.bg(hover).text_color(t.foreground))
        .child(label.into())
}

/// 标题栏右侧图标操作。
pub fn title_action_icon(id: &'static str, icon: &str, cx: &App) -> impl IntoElement {
    let t = cx.theme();
    let hover = t.surface_hover;
    div()
        .id(id)
        .size(px(24.0))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(px(crate::token::RADIUS_CONTROL))
        .cursor_pointer()
        .hover(move |style| style.bg(hover))
        .child(ui::icon_element(icon, t.muted_foreground.into(), 16.0))
}

fn title_drag_area() -> gpui::Div {
    div()
        .flex_1()
        .min_w(px(24.0))
        .h_full()
        .window_control_area(WindowControlArea::Drag)
        .on_mouse_down(MouseButton::Left, |event, window, cx| {
            if event.click_count >= 2 {
                if cfg!(target_os = "macos") {
                    window.titlebar_double_click();
                } else {
                    window.zoom_window();
                }
            } else if cfg!(any(target_os = "linux", target_os = "freebsd")) {
                window.start_window_move();
            }
            cx.stop_propagation();
        })
}

/// 图标渲染（走 qingqi-ui 的资源解析，支持 `icons/*.svg` 与 lucide 名称）。
fn qingqi_ui_icon(icon: &str, tint: gpui::Rgba, size: f32) -> impl IntoElement {
    ui::icon_element(icon, tint, size)
}

/// 分隔线：面板内部使用，1px `border_subtle`。
pub fn hairline(cx: &App) -> gpui::Div {
    let t = cx.theme();
    div()
        .h(px(1.0))
        .w_full()
        .flex_none()
        .bg(theme::rgba_with_alpha(t.border.into(), 1.0))
}
