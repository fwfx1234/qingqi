//! 基础弹窗（`Popover`）——**全仓唯一的层原语**。
//!
//! `Modal` / `Sheet` / `Menu` / `Toast` / `Coachmark` 都不是并列的「层类型」，
//! 而是基于本类型组合出来的**面板模板**：它们只负责内部结构（标题栏 / 行高 /
//! 按钮行 / 堆叠 / 挖洞气泡），层语义（定位、遮罩、焦点、关闭）全部委托回这里。
//!
//! 因此新增一种弹窗时，**不要**再定义一种层：先用 [`Popover`] 把四个轴配出来，
//! 只有「内部版式确实不一样」时才单独写一个模板类型。

use std::rc::Rc;

use gpui::{
    AnyElement, App, IntoElement, ParentElement, Pixels, SharedString, Styled, Window, div, px,
};
use qingqi_plugin::layer::{Anchor, Backdrop, DismissHandler, FrameAlign, Layer};

/// 面板外壳的视觉档位。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    /// 浮在内容上（popover / menu / toast）：圆角 10 + 阴影。
    Floating,
    /// 一块独立的卡片（modal）：圆角 14 + 阴影。
    Panel,
    /// 不加外壳——内容自己就是整块面板（sheet 需要 `h_full` 定尺寸、
    /// coachmark 需要铺满整窗画挖洞，都不能被一层 shrink-wrap 包住）。
    Bare,
}

type PanelBuilder = Box<dyn FnOnce(&mut Window, &mut App) -> AnyElement>;

/// 基础弹窗：一层可定位、可遮罩、可锁焦点的面板。
pub struct Popover {
    id: SharedString,
    anchor: Anchor,
    width: Option<Pixels>,
    padding: Pixels,
    surface: Surface,
    backdrop: Backdrop,
    dismiss_on_outside: bool,
    dismiss_on_escape: bool,
    trap_focus: bool,
    default_focus: Option<gpui::FocusHandle>,
    on_dismiss: Option<DismissHandler>,
    content: Option<AnyElement>,
    /// 需要 `&App` 才能取 token 的内容构造器（模板用）。
    builder: Option<PanelBuilder>,
}

impl Popover {
    /// 中性起点：透明捕获层、点外部关闭、Esc 关闭、不锁焦点、浮动外壳。
    pub fn new(id: impl Into<SharedString>, anchor: Anchor) -> Self {
        Self {
            id: id.into(),
            anchor,
            width: None,
            padding: px(12.0),
            surface: Surface::Floating,
            backdrop: Backdrop::Catcher,
            dismiss_on_outside: true,
            dismiss_on_escape: true,
            trap_focus: false,
            default_focus: None,
            on_dismiss: None,
            content: None,
            builder: None,
        }
    }

    // ---- 定位：锚在某个点上 ----

    pub fn at(id: impl Into<SharedString>, position: gpui::Point<Pixels>) -> Self {
        Self::new(id, Anchor::Point(position))
    }

    pub fn anchor_to(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::new(id, Anchor::Below(bounds))
    }

    pub fn anchor_to_end(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::new(id, Anchor::BelowEnd(bounds))
    }

    pub fn above(id: impl Into<SharedString>, bounds: gpui::Bounds<Pixels>) -> Self {
        Self::new(id, Anchor::Above(bounds))
    }

    // ---- 定位：整窗对齐（Modal / Sheet / Coachmark / Toast 走这里）----

    pub fn frame(id: impl Into<SharedString>, align: FrameAlign) -> Self {
        Self::new(id, Anchor::Frame(align))
    }

    // ---- 视觉 ----

    /// 建议总是设置宽度：`anchored` 的内容宽度不受父容器约束，
    /// 不设宽度时自动撑满文字宽度，长文本会变成一条横线。
    pub fn width(mut self, width: Pixels) -> Self {
        self.width = Some(width);
        self
    }

    pub fn padding(mut self, padding: Pixels) -> Self {
        self.padding = padding;
        self
    }

    pub fn surface(mut self, surface: Surface) -> Self {
        self.surface = surface;
        self
    }

    // ---- 层语义 ----

    pub fn backdrop(mut self, backdrop: Backdrop) -> Self {
        self.backdrop = backdrop;
        self
    }

    pub fn dismiss_on_outside(mut self, yes: bool) -> Self {
        self.dismiss_on_outside = yes;
        self
    }

    pub fn dismiss_on_escape(mut self, yes: bool) -> Self {
        self.dismiss_on_escape = yes;
        self
    }

    pub fn trap_focus(mut self, yes: bool) -> Self {
        self.trap_focus = yes;
        self
    }

    pub fn focus(mut self, handle: &gpui::FocusHandle) -> Self {
        self.default_focus = Some(handle.clone());
        self
    }

    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }

    // ---- 内容 ----

    /// 已构造好的元素。
    pub fn content(mut self, content: impl IntoElement) -> Self {
        self.content = Some(content.into_any_element());
        self
    }

    /// 需要 `&App` 取 token 时才构造的内容（模板用，避免在 render 里提前求值）。
    pub fn content_with(mut self, build: impl FnOnce(&App) -> AnyElement + 'static) -> Self {
        self.builder = Some(Box::new(move |_window: &mut Window, cx: &mut App| {
            build(cx)
        }));
        self
    }

    /// 需要同时拿 `&mut Window` 与 `&App` 的自定义版式（`modal_panel` 这类入口）。
    pub fn content_with_window(
        mut self,
        build: impl FnOnce(&mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        self.builder = Some(Box::new(build));
        self
    }

    fn build_panel(self, window: &mut Window, cx: &mut App) -> AnyElement {
        let anim_id = gpui::ElementId::Name(format!("{}-surface", self.id).into());
        let content = match (self.content, self.builder) {
            (Some(element), _) => Some(element),
            (None, Some(build)) => Some(build(window, cx)),
            (None, None) => None,
        };

        if self.surface == Surface::Bare {
            // 整窗 / 整高面板不加位移动效（负 margin 会让 `h_full` 溢出），
            // 交给 `host::build_layer` 的统一淡入。
            return match content {
                Some(content) => content,
                None => div().into_any_element(),
            };
        }

        let mut panel = match self.surface {
            Surface::Floating => crate::layer::host::floating_surface(cx),
            Surface::Panel => crate::layer::host::panel_surface(cx),
            Surface::Bare => unreachable!("Bare 已在上面提前返回"),
        };
        if self.padding > px(0.0) {
            panel = panel.p(self.padding);
        }
        if let Some(width) = self.width {
            panel = panel.w(width);
        }
        let panel = match content {
            Some(content) => panel.child(content),
            None => panel,
        };
        // 外壳是 shrink-wrap 的，加 4px 位移安全：Modal / Menu / 一般 popover 都走这里。
        crate::ui::motion::pop_in(panel, anim_id).into_any_element()
    }
}

impl From<Popover> for Layer {
    fn from(popover: Popover) -> Self {
        let id = popover.id.clone();
        let anchor = popover.anchor;
        let backdrop = popover.backdrop;
        let dismiss_on_outside = popover.dismiss_on_outside;
        let dismiss_on_escape = popover.dismiss_on_escape;
        let trap_focus = popover.trap_focus;
        let default_focus = popover.default_focus.clone();
        let on_dismiss = popover.on_dismiss.clone();

        let build = move |window: &mut Window, cx: &mut App| popover.build_panel(window, cx);

        let mut layer = Layer::new(id, anchor, build)
            .backdrop(backdrop)
            .dismiss_on_outside(dismiss_on_outside)
            .dismiss_on_escape(dismiss_on_escape)
            .trap_focus(trap_focus);

        if let Some(focus) = default_focus {
            layer = layer.default_focus(&focus);
        }
        if let Some(dismiss) = on_dismiss {
            layer = layer.on_dismiss(move |window, cx| dismiss(window, cx));
        }
        layer
    }
}

/// 面板内的分组标题（popover 通用小节标题）。
pub fn popover_section(title: impl Into<SharedString>, cx: &App) -> impl IntoElement {
    let t = crate::token::tokens(cx);
    let title = title.into();
    div()
        .mb(px(6.0))
        .text_size(px(crate::token::FONT_CAPTION))
        .font_weight(gpui::FontWeight::MEDIUM)
        .text_color(t.muted_foreground)
        .child(title)
}
