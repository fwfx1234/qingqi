//! 通知（Toast）。
//!
//! 与其它层不同，通知不能由视图声明的 `LayerScope` 承载：它常常从异步回调里推
//! （`handle.update(|_, cx| …)`，此时没有视图可依附），所以走一个按窗口分桶的全局中心。
//! 绘制仍然调用同一套 `deferred` 宿主思路（见 `toast_layer`），保证盖在最上层。

use std::time::Duration;

use gpui::{
    AnyElement, App, FontWeight, Global, InteractiveElement, IntoElement, ParentElement,
    SharedString, Styled, Window, WindowId, deferred, div, px,
};
use qingqi_plugin::layer::{Backdrop, FrameAlign, Layer};

use super::popover::{Popover, Surface};
use crate::token::{FONT_BODY, FONT_SMALL, RADIUS_CARD};
use crate::ui;

/// 通知的语气。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToastKind {
    Info,
    Success,
    Warning,
    Error,
}

impl ToastKind {
    fn tint(self, cx: &App) -> gpui::Hsla {
        match self {
            Self::Info => ui::info(cx),
            Self::Success => ui::success(cx),
            Self::Warning => ui::warning(cx),
            Self::Error => ui::danger(cx),
        }
    }
}

/// 一条通知。
pub struct Toast {
    kind: ToastKind,
    title: SharedString,
    message: Option<SharedString>,
    duration: Duration,
}

impl Toast {
    pub fn new(kind: ToastKind, title: impl Into<SharedString>) -> Self {
        Self {
            kind,
            title: title.into(),
            message: None,
            duration: Duration::from_millis(3200),
        }
    }

    pub fn success(title: impl Into<SharedString>) -> Self {
        Self::new(ToastKind::Success, title)
    }

    pub fn error(title: impl Into<SharedString>) -> Self {
        Self::new(ToastKind::Error, title)
    }

    pub fn warning(title: impl Into<SharedString>) -> Self {
        Self::new(ToastKind::Warning, title)
    }

    pub fn info(title: impl Into<SharedString>) -> Self {
        Self::new(ToastKind::Info, title)
    }

    /// 第二行说明（13px 正文下一档）。
    pub fn message(mut self, message: impl Into<SharedString>) -> Self {
        self.message = Some(message.into());
        self
    }

    pub fn duration(mut self, duration: Duration) -> Self {
        self.duration = duration;
        self
    }
}

struct ToastItem {
    id: u64,
    window: WindowId,
    kind: ToastKind,
    title: SharedString,
    message: Option<SharedString>,
}

/// 每个窗口最多同时显示的通知数（`docs/design/README.md` §5b）。
const MAX_VISIBLE: usize = 5;

#[derive(Default)]
struct ToastCenter {
    items: Vec<ToastItem>,
    next_id: u64,
}

impl Global for ToastCenter {}

impl ToastCenter {
    fn ensure(cx: &mut App) -> &mut Self {
        if !cx.has_global::<ToastCenter>() {
            cx.set_global(ToastCenter::default());
        }
        cx.global_mut::<ToastCenter>()
    }
}

/// 往**当前窗口**推一条通知，并按 `duration` 自动移除。
pub fn push_notification(window: &mut Window, cx: &mut App, toast: Toast) {
    let window_id = window.window_handle().window_id();
    let duration = toast.duration;
    let id = {
        let center = ToastCenter::ensure(cx);
        center.next_id += 1;
        let id = center.next_id;
        center.items.push(ToastItem {
            id,
            window: window_id,
            kind: toast.kind,
            title: toast.title,
            message: toast.message,
        });
        // 逐窗口裁剪，只保留最新的 MAX_VISIBLE 条。
        let mut seen = 0usize;
        let mut keep = vec![true; center.items.len()];
        for (index, item) in center.items.iter().enumerate().rev() {
            if item.window == window_id {
                seen += 1;
                if seen > MAX_VISIBLE {
                    keep[index] = false;
                }
            }
        }
        let mut iter = keep.into_iter();
        center.items.retain(|_| iter.next().unwrap_or(true));
        id
    };

    cx.refresh_windows();

    // 自动消失：到点后删除并重绘。任务与窗口解耦，窗口关掉也只是多一次无害的 refresh。
    cx.spawn(async move |cx| {
        cx.background_executor().timer(duration).await;
        let _ = cx.update(|cx| {
            let center = ToastCenter::ensure(cx);
            center.items.retain(|item| item.id != id);
            cx.refresh_windows();
        });
    })
    .detach();
}

/// 清掉当前窗口的所有通知。
pub fn clear_notifications(window: &Window, cx: &mut App) {
    let window_id = window.window_handle().window_id();
    let center = ToastCenter::ensure(cx);
    center.items.retain(|item| item.window != window_id);
    cx.refresh_windows();
}

/// 当前窗口是否有通知（供 `Esc` / `⌘.` 判断）。
pub fn has_notifications(window: &Window, cx: &App) -> bool {
    cx.try_global::<ToastCenter>().is_some_and(|center| {
        let window_id = window.window_handle().window_id();
        center.items.iter().any(|item| item.window == window_id)
    })
}

/// 渲染当前窗口的通知层。挂在窗口根容器的最后一个 child。
pub fn toast_layer(window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let window_id = window.window_handle().window_id();
    // 先把要画的数据拷出来，避免下面拿 &mut App 时与全局借用冲突。
    let items: Vec<(u64, ToastKind, SharedString, Option<SharedString>)> = {
        let center = cx.try_global::<ToastCenter>()?;
        center
            .items
            .iter()
            .filter(|item| item.window == window_id)
            .map(|item| (item.id, item.kind, item.title.clone(), item.message.clone()))
            .collect()
    };
    if items.is_empty() {
        return None;
    }

    let mut stack = div()
        .id("qingqi-toast-stack")
        .absolute()
        .top_0()
        .left_0()
        .size_full()
        .flex()
        .flex_col()
        .items_end()
        .gap(px(8.0))
        .p(px(16.0));

    for (id, kind, title, message) in items {
        stack = stack.child(toast_card(id, kind, title, message, cx));
    }

    // 通知不抢焦点、不接点击以外的输入，但仍要用 deferred 盖在层之上。
    let layer: Layer = Popover::frame("qingqi-toast-layer", FrameAlign::TopRight)
        .surface(Surface::Bare)
        .padding(px(0.0))
        .backdrop(Backdrop::None)
        .dismiss_on_outside(false)
        .dismiss_on_escape(false)
        .trap_focus(false)
        .content(stack)
        .into();

    let element = crate::layer::host::build_layer(layer, window, cx);
    Some(
        div()
            .id("qingqi-toast-host")
            .absolute()
            .top_0()
            .left_0()
            .size_full()
            .child(deferred(element).with_priority(qingqi_plugin::layer::TOAST_PRIORITY))
            .into_any_element(),
    )
}

fn toast_card(
    id: u64,
    kind: ToastKind,
    title: SharedString,
    message: Option<SharedString>,
    cx: &App,
) -> AnyElement {
    let t = crate::token::tokens(cx);
    let tint = kind.tint(cx);

    let mut card = div()
        .id(("toast", id as usize))
        .w(px(320.0))
        .rounded(px(RADIUS_CARD))
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .px(px(12.0))
        .py(px(10.0))
        .flex()
        .items_start()
        .gap(px(8.0));

    card = card.child(
        div()
            .mt(px(5.0))
            .size(px(8.0))
            .flex_none()
            .rounded_full()
            .bg(tint),
    );

    let mut texts = div().flex().flex_col().gap(px(2.0)).min_w(px(0.0));
    texts = texts.child(
        div()
            .text_size(px(FONT_BODY))
            .font_weight(FontWeight::MEDIUM)
            .text_color(t.foreground)
            .child(title),
    );
    if let Some(message) = message {
        texts = texts.child(
            div()
                .text_size(px(FONT_SMALL))
                .text_color(t.muted_foreground)
                .child(message),
        );
    }
    let card = card.child(texts);
    crate::ui::motion::slide_in_right(card, ("toast-anim", id as usize)).into_any_element()
}
