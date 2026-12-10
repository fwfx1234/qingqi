//! 引导层——**基于 [`Popover`] 的面板模板**：遮罩挖洞 + 高亮描边 + 步骤气泡。
//!
//! 层语义（铺满整窗、`Backdrop::Dim`、不允许点外部关闭）由 `Popover` 提供，
//! 本类型只负责挖洞与气泡版式。
//!
//! 挖洞用四块矩形围出来（上/下/左/右），比 `PathBuilder` + EvenOdd 稳：
//! 后者要处理曲面细分，圆角洞还要额外几何；四块矩形视觉等价且没有失败模式。

use std::rc::Rc;

use gpui::{
    AnyElement, App, Bounds, FontWeight, IntoElement, ParentElement, Pixels, SharedString, Styled,
    Window, canvas, div, fill, point, px, size,
};
use qingqi_plugin::layer::{Backdrop, DismissHandler, FrameAlign, Layer};

use super::popover::{Popover, Surface};
use crate::components::button::{Button, ButtonVariant, ButtonVariants};
use crate::token::{FONT_BODY, FONT_CAPTION, FONT_SUBTITLE, RADIUS_CARD};
use crate::ui;

/// 洞口外扩，避免描边压住目标内容。
const HOLE_INSET: f32 = 6.0;

/// 一个引导步骤。
#[derive(Clone)]
pub struct CoachStep {
    /// 目标区域（窗口坐标，来自 `MeasuredTarget`）。
    pub target: Bounds<Pixels>,
    pub title: SharedString,
    pub body: SharedString,
}

impl CoachStep {
    pub fn new(
        target: Bounds<Pixels>,
        title: impl Into<SharedString>,
        body: impl Into<SharedString>,
    ) -> Self {
        Self {
            target,
            title: title.into(),
            body: body.into(),
        }
    }
}

/// 一组引导。
pub struct Coachmark {
    id: SharedString,
    steps: Vec<CoachStep>,
    index: usize,
    on_finish: Option<DismissHandler>,
    on_skip: Option<DismissHandler>,
}

impl Coachmark {
    pub fn new(id: impl Into<SharedString>, steps: Vec<CoachStep>) -> Self {
        Self {
            id: id.into(),
            steps,
            index: 0,
            on_finish: None,
            on_skip: None,
        }
    }

    /// 当前步骤（越界时夹到最后一步）。
    pub fn current(mut self, index: usize) -> Self {
        self.index = index;
        self
    }

    pub fn on_finish(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_finish = Some(Rc::new(f));
        self
    }

    pub fn on_skip(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_skip = Some(Rc::new(f));
        self
    }

    fn build_panel(self, cx: &App) -> AnyElement {
        let t = crate::token::tokens(cx);
        let total = self.steps.len();
        let index = self.index.min(total.saturating_sub(1));
        let Some(step) = self.steps.get(index).cloned() else {
            return div().into_any_element();
        };

        let scrim = ui::overlay_backdrop(cx);
        let hole = Bounds {
            origin: point(
                step.target.origin.x - px(HOLE_INSET),
                step.target.origin.y - px(HOLE_INSET),
            ),
            size: size(
                step.target.size.width + px(HOLE_INSET * 2.0),
                step.target.size.height + px(HOLE_INSET * 2.0),
            ),
        };

        // 四块矩形围出洞口。
        let cutout = canvas(
            move |bounds, window, _cx| {
                let b = bounds;
                let h = hole;
                // 上
                window.paint_quad(fill(
                    Bounds {
                        origin: b.origin,
                        size: size(b.size.width, (h.origin.y - b.origin.y).max(px(0.0))),
                    },
                    scrim,
                ));
                // 下
                let bottom_top = h.origin.y + h.size.height;
                window.paint_quad(fill(
                    Bounds {
                        origin: point(b.origin.x, bottom_top),
                        size: size(
                            b.size.width,
                            (b.origin.y + b.size.height - bottom_top).max(px(0.0)),
                        ),
                    },
                    scrim,
                ));
                // 左
                window.paint_quad(fill(
                    Bounds {
                        origin: point(b.origin.x, h.origin.y),
                        size: size(
                            (h.origin.x - b.origin.x).max(px(0.0)),
                            h.size.height.min(b.size.height),
                        ),
                    },
                    scrim,
                ));
                // 右
                let right_left = h.origin.x + h.size.width;
                window.paint_quad(fill(
                    Bounds {
                        origin: point(right_left, h.origin.y),
                        size: size(
                            (b.origin.x + b.size.width - right_left).max(px(0.0)),
                            h.size.height.min(b.size.height),
                        ),
                    },
                    scrim,
                ));
            },
            |_state, _bounds, _window, _cx| {},
        );

        let ring = div()
            .absolute()
            .left(hole.origin.x)
            .top(hole.origin.y)
            .w(hole.size.width)
            .h(hole.size.height)
            .rounded(px(RADIUS_CARD))
            .border_2()
            .border_color(t.accent);

        let is_last = index + 1 >= total;
        let mut footer = div().flex().items_center().gap(px(8.0));
        footer = footer.child(
            div()
                .flex_1()
                .text_size(px(FONT_CAPTION))
                .text_color(t.muted_foreground)
                .child(format!("{} / {}", index + 1, total)),
        );
        if let Some(skip) = self.on_skip.clone() {
            footer = footer.child(
                Button::new("coach-skip")
                    .label("跳过")
                    .with_variant(ButtonVariant::Ghost)
                    .on_click(move |_, window, cx| skip(window, cx)),
            );
        }
        if is_last && let Some(finish) = self.on_finish.clone() {
            footer = footer.child(
                Button::new("coach-finish")
                    .label("完成")
                    .with_variant(ButtonVariant::Primary)
                    .on_click(move |_, window, cx| finish(window, cx)),
            );
        }

        let bubble = crate::layer::host::floating_surface(cx)
            .w(px(300.0))
            .p(px(14.0))
            .flex()
            .flex_col()
            .gap(px(8.0))
            .child(
                div()
                    .text_size(px(FONT_SUBTITLE))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(t.foreground)
                    .child(step.title.clone()),
            )
            .child(
                div()
                    .text_size(px(FONT_BODY))
                    .text_color(t.muted_foreground)
                    .child(step.body.clone()),
            )
            .child(div().h(px(1.0)).w_full().bg(t.border))
            .child(footer);

        // 气泡挂洞口下方；靠近底部时 `anchored` 会把它夹回窗口内。
        div()
            .absolute()
            .top_0()
            .left_0()
            .size_full()
            .child(cutout)
            .child(ring)
            .child(div().absolute().top_0().left_0().size_full().child(
                crate::layer::host::anchor_floating(
                    bubble.into_any_element(),
                    point(hole.origin.x, hole.origin.y + hole.size.height),
                ),
            ))
            .into_any_element()
    }
}

impl From<Coachmark> for Layer {
    fn from(tour: Coachmark) -> Self {
        let id = tour.id.clone();
        let on_dismiss = tour.on_skip.clone();

        // 引导层自己画整窗遮罩（挖洞），所以不加 Popover 外壳。
        let mut popover = Popover::frame(id, FrameAlign::Full)
            .surface(Surface::Bare)
            .padding(px(0.0))
            .backdrop(Backdrop::Dim)
            .dismiss_on_outside(false)
            .dismiss_on_escape(true)
            .trap_focus(true)
            .content_with(move |cx| tour.build_panel(cx));

        if let Some(dismiss) = on_dismiss {
            popover = popover.on_dismiss(move |window, cx| dismiss(window, cx));
        }
        popover.into()
    }
}
