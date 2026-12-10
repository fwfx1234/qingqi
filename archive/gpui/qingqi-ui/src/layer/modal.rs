//! 模态对话框——**基于 [`Popover`] 的面板模板**。
//!
//! 层语义（居中定位、`Backdrop::Dim`、焦点陷阱）由 `Popover` 提供，本类型只负责
//! 内部结构（`docs/design/README.md` §25）：图标 36 → 标题/副标题 → 正文 →
//! 分割线 → 按钮行（取消在左、确认在右）；危险项确认按钮染红，且不响应 Enter。

use std::rc::Rc;

use gpui::{
    AnyElement, App, ClickEvent, FocusHandle, FontWeight, InteractiveElement, IntoElement,
    ParentElement, Pixels, SharedString, StatefulInteractiveElement, Styled, Window, div,
    prelude::FluentBuilder, px,
};
use qingqi_plugin::layer::{Backdrop, FrameAlign, Layer};

use super::popover::{Popover, Surface};
use crate::components::button::{Button, ButtonVariant, ButtonVariants};
use crate::token::{FONT_BODY, FONT_CAPTION, FONT_SUBTITLE};

/// 图标档位：危险（红）/ 中性（强调色）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModalIcon {
    Danger,
    Neutral,
}

type ClickHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;
type DismissHandler = Rc<dyn Fn(&mut Window, &mut App)>;

/// 一个模态对话框。
pub struct Modal {
    id: SharedString,
    width: Pixels,
    max_height: Option<Pixels>,
    title: Option<SharedString>,
    subtitle: Option<SharedString>,
    icon: Option<ModalIcon>,
    content: Option<AnyElement>,
    primary: Option<(SharedString, ClickHandler)>,
    secondary: Option<(SharedString, ClickHandler)>,
    tertiary: Option<(SharedString, ClickHandler)>,
    danger: bool,
    dismiss_on_backdrop: bool,
    default_focus: Option<FocusHandle>,
    on_dismiss: Option<DismissHandler>,
}

impl Modal {
    /// 默认 420 宽（设计稿 §25 的统一宽度）。
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            width: px(420.0),
            max_height: None,
            title: None,
            subtitle: None,
            icon: None,
            content: None,
            primary: None,
            secondary: None,
            tertiary: None,
            danger: false,
            dismiss_on_backdrop: true,
            default_focus: None,
            on_dismiss: None,
        }
    }

    pub fn width(mut self, width: Pixels) -> Self {
        self.width = width;
        self
    }

    pub fn max_height(mut self, height: Pixels) -> Self {
        self.max_height = Some(height);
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

    pub fn icon(mut self, icon: ModalIcon) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn content(mut self, content: impl IntoElement) -> Self {
        self.content = Some(content.into_any_element());
        self
    }

    pub fn primary(
        mut self,
        label: impl Into<SharedString>,
        on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.primary = Some((label.into(), Rc::new(on_click)));
        self
    }

    pub fn secondary(
        mut self,
        label: impl Into<SharedString>,
        on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.secondary = Some((label.into(), Rc::new(on_click)));
        self
    }

    /// 中间那个次要动作（如「跳过已有」），排在取消与确认之间。
    pub fn tertiary(
        mut self,
        label: impl Into<SharedString>,
        on_click: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.tertiary = Some((label.into(), Rc::new(on_click)));
        self
    }

    /// 危险操作：主按钮染红实心，且 Enter 不触发主按钮。
    pub fn danger(mut self, danger: bool) -> Self {
        self.danger = danger;
        if danger && self.icon.is_none() {
            self.icon = Some(ModalIcon::Danger);
        }
        self
    }

    pub fn dismiss_on_backdrop(mut self, yes: bool) -> Self {
        self.dismiss_on_backdrop = yes;
        self
    }

    pub fn default_focus(mut self, handle: &FocusHandle) -> Self {
        self.default_focus = Some(handle.clone());
        self
    }

    /// 关闭回调（点遮罩 / Esc 时触发）。
    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }

    /// 只构造内部结构；外壳（圆角 / 边框 / 阴影 / 宽度）由 `Popover` 负责。
    fn build_body(self, cx: &App) -> AnyElement {
        let t = crate::token::tokens(cx);
        let danger = self.danger;

        let mut panel = div()
            .flex()
            .flex_col()
            .when_some(self.max_height, |this, h| this.max_h(h));

        // 头部：图标 + 标题 / 副标题
        if self.icon.is_some() || self.title.is_some() {
            let mut head = div()
                .flex()
                .items_start()
                .gap(px(12.0))
                .px(px(20.0))
                .pt(px(20.0));
            if let Some(icon) = self.icon {
                let tint = match icon {
                    ModalIcon::Danger => t.danger,
                    ModalIcon::Neutral => t.accent,
                };
                let icon_bg = gpui::Hsla { a: 0.10, ..tint };
                head = head.child(
                    div()
                        .size(px(36.0))
                        .flex_none()
                        .rounded_full()
                        .bg(icon_bg)
                        .flex()
                        .items_center()
                        .justify_center()
                        .text_size(px(16.0))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(tint)
                        .child(match icon {
                            ModalIcon::Danger => "!",
                            ModalIcon::Neutral => "i",
                        }),
                );
            }
            let mut titles = div().flex().flex_col().gap(px(4.0)).min_w(px(0.0));
            if let Some(title) = self.title {
                titles = titles.child(
                    div()
                        .text_size(px(FONT_SUBTITLE))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(t.foreground)
                        .child(title),
                );
            }
            if let Some(subtitle) = self.subtitle {
                titles = titles.child(
                    div()
                        .text_size(px(FONT_CAPTION))
                        .text_color(t.muted_foreground)
                        .child(subtitle),
                );
            }
            head = head.child(titles);
            panel = panel.child(head);
        }

        // 正文
        if let Some(content) = self.content {
            let scrolls = self.max_height.is_some();
            let body = div()
                .id("modal-body")
                .px(px(20.0))
                .pt(px(12.0))
                .pb(px(16.0))
                .when(scrolls, |this| {
                    this.overflow_y_scroll().scrollbar_width(px(6.0))
                });
            panel = panel.child(body.child(content));
        }

        // 按钮行
        if self.primary.is_some() || self.secondary.is_some() || self.tertiary.is_some() {
            let mut row = div()
                .flex()
                .justify_end()
                .gap(px(8.0))
                .px(px(20.0))
                .py(px(12.0))
                .border_t_1()
                .border_color(t.border)
                .bg(t.background);

            if let Some((label, handler)) = self.secondary {
                row = row.child(
                    Button::new("modal-secondary")
                        .label(label)
                        .with_variant(ButtonVariant::Secondary)
                        .on_click(move |event, window, cx| handler(event, window, cx)),
                );
            }
            if let Some((label, handler)) = self.tertiary {
                row = row.child(
                    Button::new("modal-tertiary")
                        .label(label)
                        .with_variant(ButtonVariant::Secondary)
                        .on_click(move |event, window, cx| handler(event, window, cx)),
                );
            }
            if let Some((label, handler)) = self.primary {
                let variant = if danger {
                    ButtonVariant::Danger
                } else {
                    ButtonVariant::Primary
                };
                row = row.child(
                    Button::new("modal-primary")
                        .label(label)
                        .with_variant(variant)
                        .on_click(move |event, window, cx| handler(event, window, cx)),
                );
            }
            panel = panel.child(row);
        }

        panel.into_any_element()
    }
}

impl From<Modal> for Layer {
    fn from(modal: Modal) -> Self {
        let id = modal.id.clone();
        let width = modal.width;
        let dismiss_on_outside = modal.dismiss_on_backdrop;
        let on_dismiss = modal.on_dismiss.clone();
        let default_focus = modal.default_focus.clone();

        let mut popover = Popover::frame(id, FrameAlign::Center)
            .surface(Surface::Panel)
            .padding(px(0.0))
            .width(width)
            .backdrop(Backdrop::Dim)
            .trap_focus(true)
            .dismiss_on_outside(dismiss_on_outside)
            .content_with(move |cx| modal.build_body(cx));

        if let Some(focus) = default_focus {
            popover = popover.focus(&focus);
        }
        if let Some(dismiss) = on_dismiss {
            popover = popover.on_dismiss(move |window, cx| dismiss(window, cx));
        }
        popover.into()
    }
}

/// 设计稿 §25 的固定结构：420 宽、危险图标、红主按钮、取消在左。
pub fn confirm(
    id: impl Into<SharedString>,
    title: impl Into<SharedString>,
    body: impl Into<SharedString>,
    cx: &App,
) -> Modal {
    let body_color = crate::token::tokens(cx).muted_foreground;
    Modal::new(id)
        .width(px(420.0))
        .title(title)
        .icon(ModalIcon::Danger)
        .danger(true)
        .content(
            div()
                .text_size(px(FONT_BODY))
                .text_color(body_color)
                .child(body.into()),
        )
}
