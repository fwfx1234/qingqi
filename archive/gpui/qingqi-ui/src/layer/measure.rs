//! 锚点测量：给"挂在某个元素下面"的浮层提供坐标。
//!
//! GPUI 0.2.2 的 `anchored()` 没有 anchor-to-element，坐标要自己量。
//! `Div::on_children_prepainted` 回调给出的正是**窗口坐标**的 bounds
//! （`div.rs:1386`），可以直接喂给 `Menu::anchor_to` / `Popover::anchor_to`。
//!
//! 时序：prepaint 写值 → 点击回调里读上一帧的值 → 下一帧渲染即用精确坐标。
//! 因此在打开浮层的那一刻读到的永远是准确的，不会错位。

use std::cell::RefCell;
use std::rc::Rc;

use gpui::{App, Bounds, IntoElement, ParentElement, Pixels, Window, div};

/// 记录某个元素的窗口坐标区域。
#[derive(Clone, Default)]
pub struct MeasuredTarget {
    bounds: Rc<RefCell<Option<Bounds<Pixels>>>>,
}

impl MeasuredTarget {
    pub fn new() -> Self {
        Self::default()
    }

    /// 包一层测量容器。被包裹的元素作为唯一 child，测量的是它自己的 bounds。
    pub fn attach(&self, child: impl IntoElement) -> impl IntoElement {
        let slot = Rc::clone(&self.bounds);
        div().child(child).on_children_prepainted(
            move |bounds, _window: &mut Window, _cx: &mut App| {
                if let Some(first) = bounds.first() {
                    *slot.borrow_mut() = Some(*first);
                }
            },
        )
    }

    /// 最近一帧测到的地方（窗口坐标）。
    pub fn bounds(&self) -> Option<Bounds<Pixels>> {
        *self.bounds.borrow()
    }

    /// 读不到时退化为 `None`，调用方可以改用鼠标坐标兜底。
    pub fn has_bounds(&self) -> bool {
        self.bounds.borrow().is_some()
    }

    pub fn clear(&self) {
        *self.bounds.borrow_mut() = None;
    }
}

/// 用一个无状态容器测量子元素（不需要保存 `MeasuredTarget` 的场合，
/// 比如"点一次就弹一次"的下拉，可以在点击回调里用 `event.position()` 代替）。
pub fn measure_once(
    child: impl IntoElement,
    sink: impl Fn(Bounds<Pixels>) + 'static,
) -> impl IntoElement {
    div()
        .child(child)
        .on_children_prepainted(move |bounds, _window: &mut Window, _cx: &mut App| {
            if let Some(first) = bounds.first() {
                sink(*first);
            }
        })
}
