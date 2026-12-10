//! 动效（motion）：三档时长 + 三个入场动画。
//!
//! 只做**入场**，不做退出。原因：层一旦从 `LayerScope` 移除，`deferred` 的
//! element 当帧就没了，GPUI 没有"元素已卸载但保留到动画结束"的机制；
//! 硬做会得到一个残影 —— 所以退出统一走"立刻消失 + Toast 用停留时长补偿"。
//!
//! 时长只有三档，别再引入第四档：
//! - [`FAST`] 120ms —— 悬停反馈、淡入（点状、不移动）
//! - [`BASE`] 180ms —— 面板入场（`pop_in`）
//! - [`SLOW`] 240ms —— 侧滑、引导层
//!
//! 所有动画都要求元素带稳定 `.id()`：`AnimationElement::request_layout`
//! 会 `global_id.unwrap()`，而 id 是它拿到 global id 的唯一途径。
//!
//! ```ignore
//! let panel = div().id("my-panel").child(content);
//! motion::pop_in(panel, "my-panel")
//! ```

use std::time::Duration;

use gpui::{
    Animation, AnimationElement, AnimationExt as _, ElementId, IntoElement, Styled, ease_out_quint,
    px,
};

/// 悬停反馈、淡入。
pub const FAST: Duration = Duration::from_millis(120);
/// 面板入场。
pub const BASE: Duration = Duration::from_millis(180);
/// 侧滑、引导层。
pub const SLOW: Duration = Duration::from_millis(240);

/// 入场位移量（`pop_in` 的起点偏移）。
const POP_OFFSET: f32 = 4.0;
/// 侧滑位移量（`slide_in_right` 的起点偏移）。
const SLIDE_OFFSET: f32 = 8.0;

/// 纯淡入。**不移动**，所以对任何尺寸的面板都安全（整窗层、整高抽屉都用它）。
pub fn fade_in<E>(element: E, id: impl Into<ElementId>) -> AnimationElement<E>
where
    E: IntoElement + Styled + 'static,
{
    element.with_animation(
        id,
        Animation::new(FAST).with_easing(ease_out_quint()),
        |el, delta| el.opacity(delta),
    )
}

/// 淡入 + 从下往上 4px 归位。**只给 shrink-wrap 的面板用**
/// （Modal / Menu / Popover）。整高或整宽的面板请用 [`fade_in`]：
/// 负 `margin-top` 会让 `h_full` 的元素溢出 4px。
pub fn pop_in<E>(element: E, id: impl Into<ElementId>) -> AnimationElement<E>
where
    E: IntoElement + Styled + 'static,
{
    element.with_animation(
        id,
        Animation::new(BASE).with_easing(ease_out_quint()),
        |el, delta| {
            let offset = POP_OFFSET * (1.0 - delta);
            el.opacity(delta).mt(px(-offset))
        },
    )
}

/// 淡入 + 从右往左 8px 归位。给贴右的通知条、右侧抽屉内容用。
pub fn slide_in_right<E>(element: E, id: impl Into<ElementId>) -> AnimationElement<E>
where
    E: IntoElement + Styled + 'static,
{
    element.with_animation(
        id,
        Animation::new(SLOW).with_easing(ease_out_quint()),
        |el, delta| {
            let offset = SLIDE_OFFSET * (1.0 - delta);
            el.opacity(delta).ml(px(offset))
        },
    )
}
