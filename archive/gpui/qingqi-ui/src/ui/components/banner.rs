//! 提示条（Banner）：行内的 info / success / warning / danger 条，可带一个动作或关闭。
//!
//! 与 [`ui::status_bar`](crate::ui::status_bar) 的分工：`status_bar` 是窗口底部固定的
//! 一行状态；`Banner` 是**内容区里**的临时反馈（表单错误、导入结果、权限提示）。
//!
//! 收敛自 anti-peeping 的错误行、clipboard 设置页的 message、http-capture 的 `notice`。

use std::rc::Rc;

use gpui::{
    App, ClickEvent, ElementId, Hsla, InteractiveElement as _, IntoElement, ParentElement,
    RenderOnce, SharedString, StatefulInteractiveElement as _, Styled, Window, div, px,
};

use crate::components::theme::ActiveTheme as _;
use crate::theme;
use crate::ui;

type ClickHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// 语气。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BannerKind {
    Info,
    Success,
    Warning,
    Danger,
}

impl BannerKind {
    fn tint(self, cx: &App) -> Hsla {
        match self {
            Self::Info => ui::info(cx),
            Self::Success => ui::success(cx),
            Self::Warning => ui::warning(cx),
            Self::Danger => ui::danger(cx),
        }
    }
}

#[derive(IntoElement)]
pub struct Banner {
    kind: BannerKind,
    message: SharedString,
    action: Option<(SharedString, ClickHandler)>,
    on_close: Option<ClickHandler>,
}

impl Banner {
    pub fn info(message: impl Into<SharedString>) -> Self {
        Self::new(BannerKind::Info, message)
    }
    pub fn success(message: impl Into<SharedString>) -> Self {
        Self::new(BannerKind::Success, message)
    }
    pub fn warning(message: impl Into<SharedString>) -> Self {
        Self::new(BannerKind::Warning, message)
    }
    pub fn danger(message: impl Into<SharedString>) -> Self {
        Self::new(BannerKind::Danger, message)
    }

    fn new(kind: BannerKind, message: impl Into<SharedString>) -> Self {
        Self {
            kind,
            message: message.into(),
            action: None,
            on_close: None,
        }
    }

    /// 右侧的文字动作（「重试」「查看详情」）。
    pub fn action(
        mut self,
        label: impl Into<SharedString>,
        f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.action = Some((label.into(), Rc::new(f)));
        self
    }

    /// 右侧的关闭叉。
    pub fn closable(mut self, f: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.on_close = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for Banner {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let tint = self.kind.tint(cx);
        let bg = Hsla { a: 0.10, ..tint };
        let border = Hsla { a: 0.30, ..tint };

        let message_id = self.message.clone();
        let mut banner = div()
            .w_full()
            .px(theme::space_3())
            .py(theme::space_2())
            .flex()
            .items_center()
            .gap(theme::space_2())
            .rounded(theme::radius_md())
            .bg(bg)
            .border_1()
            .border_color(border)
            .text_size(theme::font_size_body())
            .text_color(cx.theme().foreground())
            .child(div().size(px(6.0)).flex_none().rounded_full().bg(tint))
            .child(div().flex_1().min_w(px(0.0)).child(self.message));

        if let Some((label, handler)) = self.action {
            banner = banner.child(
                div()
                    .id(ElementId::Name(
                        format!("banner-action-{message_id}").into(),
                    ))
                    .flex_none()
                    .cursor_pointer()
                    .text_size(theme::font_size_caption())
                    .font_weight(gpui::FontWeight::MEDIUM)
                    .text_color(tint)
                    .on_click(move |event, window, cx| handler(event, window, cx))
                    .child(label),
            );
        }
        if let Some(handler) = self.on_close {
            banner = banner.child(
                div()
                    .id(ElementId::Name(format!("banner-close-{message_id}").into()))
                    .flex_none()
                    .size(px(16.0))
                    .flex()
                    .items_center()
                    .justify_center()
                    .cursor_pointer()
                    .text_color(tint)
                    .on_click(move |event, window, cx| handler(event, window, cx))
                    .child("✕"),
            );
        }
        banner
    }
}
