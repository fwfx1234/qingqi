//! 侧边抽屉——**基于 [`Popover`] 的面板模板**。
//!
//! 层语义（贴边定位、`Backdrop::Scrim`、焦点陷阱）由 `Popover` 提供，本类型只负责
//! 内部结构。设计稿 07 / 09b / 20：设置层、请求构造器等用右侧 400 宽抽屉，
//! 半模态（遮罩比模态浅一档），点遮罩关闭。

use std::rc::Rc;

use gpui::{
    AnyElement, App, InteractiveElement, IntoElement, ParentElement, Pixels, SharedString,
    StatefulInteractiveElement, Styled, Window, div, px,
};
use qingqi_plugin::layer::{Backdrop, DismissHandler, FrameAlign, Layer};

use super::popover::{Popover, Surface};
use crate::token::{FONT_BODY, FONT_SUBTITLE, TITLE_BAR_HEIGHT};

/// 抽屉贴哪条边。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SheetSide {
    Right,
    Left,
    Bottom,
}

impl SheetSide {
    fn align(self) -> FrameAlign {
        match self {
            Self::Right => FrameAlign::Right,
            Self::Left => FrameAlign::Left,
            Self::Bottom => FrameAlign::Bottom,
        }
    }
}

/// 一个侧边抽屉。
pub struct Sheet {
    id: SharedString,
    side: SheetSide,
    /// 左右抽屉 = 宽度；底部抽屉 = 高度。
    size: Pixels,
    title: Option<SharedString>,
    subtitle: Option<SharedString>,
    content: Option<AnyElement>,
    footer: Option<AnyElement>,
    dismiss_on_backdrop: bool,
    on_dismiss: Option<DismissHandler>,
}

impl Sheet {
    /// 默认右侧 400 宽（设计稿 09b）。
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            side: SheetSide::Right,
            size: px(400.0),
            title: None,
            subtitle: None,
            content: None,
            footer: None,
            dismiss_on_backdrop: true,
            on_dismiss: None,
        }
    }

    pub fn side(mut self, side: SheetSide) -> Self {
        self.side = side;
        self
    }

    pub fn width(mut self, width: Pixels) -> Self {
        self.size = width;
        self
    }

    /// 底部抽屉用高度。
    pub fn height(mut self, height: Pixels) -> Self {
        self.size = height;
        self
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }

    pub fn subtitle(mut self, subtitle: impl Into<SharedString>) -> Self {
        self.subtitle = Some(subtitle.into());
        self
    }

    pub fn content(mut self, content: impl IntoElement) -> Self {
        self.content = Some(content.into_any_element());
        self
    }

    pub fn footer(mut self, footer: impl IntoElement) -> Self {
        self.footer = Some(footer.into_any_element());
        self
    }

    pub fn dismiss_on_backdrop(mut self, yes: bool) -> Self {
        self.dismiss_on_backdrop = yes;
        self
    }

    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }

    fn build_panel(self, cx: &App) -> AnyElement {
        let t = crate::token::tokens(cx);
        let side = self.side;
        let mut panel = crate::layer::host::panel_surface(cx).flex().flex_col();

        panel = match side {
            SheetSide::Right | SheetSide::Left => panel.h_full().w(self.size),
            SheetSide::Bottom => panel.w_full().h(self.size),
        };

        if self.title.is_some() || self.subtitle.is_some() {
            let mut head = div()
                .h(px(TITLE_BAR_HEIGHT))
                .flex_none()
                .w_full()
                .px(px(16.0))
                .flex()
                .flex_col()
                .justify_center()
                .gap(px(1.0))
                .border_b_1()
                .border_color(t.border)
                .bg(t.sidebar);
            if let Some(title) = self.title {
                head = head.child(
                    div()
                        .text_size(px(FONT_SUBTITLE))
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .text_color(t.foreground)
                        .child(title),
                );
            }
            if let Some(subtitle) = self.subtitle {
                head = head.child(
                    div()
                        .text_size(px(11.0))
                        .text_color(t.muted_foreground)
                        .child(subtitle),
                );
            }
            panel = panel.child(head);
        }

        let mut body = div()
            .id("sheet-body")
            .flex_1()
            .min_h(px(0.0))
            .w_full()
            .overflow_y_scroll()
            .scrollbar_width(px(6.0))
            .px(px(16.0))
            .py(px(12.0));
        if let Some(content) = self.content {
            body = body.child(content);
        } else {
            body = body.child(
                div()
                    .text_size(px(FONT_BODY))
                    .text_color(t.muted_foreground)
                    .child(""),
            );
        }
        panel = panel.child(body);

        if let Some(footer) = self.footer {
            panel = panel.child(
                div()
                    .flex_none()
                    .w_full()
                    .px(px(16.0))
                    .py(px(12.0))
                    .border_t_1()
                    .border_color(t.border)
                    .bg(t.background)
                    .child(footer),
            );
        }

        panel.into_any_element()
    }
}

impl From<Sheet> for Layer {
    fn from(sheet: Sheet) -> Self {
        let id = sheet.id.clone();
        let align = sheet.side.align();
        let dismiss = sheet.dismiss_on_backdrop;
        let on_dismiss = sheet.on_dismiss.clone();

        // `Surface::Bare`：抽屉的 `h_full` 必须相对窗口成立，不能被一层
        // shrink-wrap 的 Popover 外壳包住，否则高度会塌成内容高度。
        let mut popover = Popover::frame(id, align)
            .surface(Surface::Bare)
            .padding(px(0.0))
            .backdrop(Backdrop::Scrim)
            .trap_focus(true)
            .dismiss_on_outside(dismiss)
            .content_with(move |cx| sheet.build_panel(cx));

        if let Some(dismiss) = on_dismiss {
            popover = popover.on_dismiss(move |window, cx| dismiss(window, cx));
        }
        popover.into()
    }
}
