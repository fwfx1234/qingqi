//! 通用小控件适配：把 `Button` / `Switch` 包成与业务无关的轻量调用。
//!
//! 收敛自 clipboard `view/shared.rs` 的 `pill_button` / `toggle_control`
//! （两个以上插件在用同一套写法）。

use crate::components::button::Button;
use crate::components::styled::Sizable;
use crate::components::styled::Size;
use crate::components::switch::Switch;
use gpui::{App, ClickEvent, ElementId};

/// 小号紧凑按钮（“保存”“清空”这类行内操作）。
pub fn pill_button(
    label: &'static str,
    handler: impl Fn(&ClickEvent, &mut App) + 'static,
) -> impl gpui::IntoElement {
    Button::new(ElementId::Name(format!("pill-{label}").into()))
        .label(label)
        .compact()
        .with_size(Size::Small)
        .on_click(move |event, _window, cx| handler(event, cx))
}

/// 开关（设置行右侧的启用开关）。
pub fn toggle_control(
    id: impl Into<ElementId>,
    enabled: bool,
    handler: impl Fn(&mut App) + 'static,
) -> impl gpui::IntoElement {
    Switch::new(id)
        .checked(enabled)
        .on_click(move |_checked, _window, cx| handler(cx))
}
