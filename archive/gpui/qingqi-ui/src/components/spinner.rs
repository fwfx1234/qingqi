//! 加载指示（Spinner）：行内 / 按钮内 / 列表占位用的小转圈。
//!
//! `ui::components::loading_state` 是整块的骨架屏，管不了"这一行正在加载"。
//! GPUI 0.2.2 没有 transform/rotate，所以这里用 8 个点绕圆周做相位亮度变化，
//! 视觉上与转圈等价，且不依赖 canvas 的路径细分。

use std::time::Duration;

use gpui::{
    Animation, AnimationExt as _, App, Hsla, InteractiveElement as _, IntoElement, ParentElement,
    Pixels, RenderOnce, SharedString, Styled, Window, div, px,
};

use crate::ui;

/// 一圈点的数量。
const DOTS: u32 = 8;
/// 转一圈的时长。
const PERIOD_MS: u64 = 720;

/// 转圈指示器。
#[derive(IntoElement)]
pub struct Spinner {
    id: SharedString,
    size: Pixels,
    tint: Option<Hsla>,
}

impl Spinner {
    pub fn new() -> Self {
        Self {
            id: "qingqi-spinner".into(),
            size: px(14.0),
            tint: None,
        }
    }

    pub fn size(mut self, size: Pixels) -> Self {
        self.size = size;
        self
    }

    /// 默认取 `text_secondary`。
    pub fn tint(mut self, tint: Hsla) -> Self {
        self.tint = Some(tint);
        self
    }

    /// 同一屏有多个 spinner 时用不同 id，避免共享动画相位（不共享也不影响正确性）。
    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = id.into();
        self
    }
}

impl Default for Spinner {
    fn default() -> Self {
        Self::new()
    }
}

impl RenderOnce for Spinner {
    fn render(self, _window: &mut Window, cx: &mut App) -> impl IntoElement {
        let size = self.size;
        let tint = self.tint.unwrap_or_else(|| ui::text_secondary(cx));
        let side: f32 = size.into();
        let dot = side * 0.2;
        let radius = (side - dot) / 2.0;
        let center = side / 2.0;
        let id = self.id;

        div().id(id.clone()).size(size).relative().with_animation(
            id,
            Animation::new(Duration::from_millis(PERIOD_MS)).repeat(),
            move |mut el, delta| {
                for index in 0..DOTS {
                    let phase = index as f32 / DOTS as f32;
                    // delta 越大越"早"熄灭，形成尾迹。
                    let trail = (delta + phase) % 1.0;
                    let alpha = 0.12 + 0.88 * (1.0 - trail);
                    let angle = phase * std::f32::consts::TAU;
                    el = el.child(
                        div()
                            .absolute()
                            .left(px(center + radius * angle.cos() - dot / 2.0))
                            .top(px(center + radius * angle.sin() - dot / 2.0))
                            .size(px(dot))
                            .rounded_full()
                            .bg(Hsla { a: alpha, ..tint }),
                    );
                }
                el
            },
        )
    }
}

/// 便捷构造：`spinner(px(14.0))`。
pub fn spinner(size: Pixels) -> Spinner {
    Spinner::new().size(size)
}
