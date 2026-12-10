//! 交互态（InteractState）：hover / active / selected / focus / disabled / loading
//! 的**语义**映射，一处定义，各组件共用。
//!
//! 在此之前，每个插件都自己拍颜色：`row_hover`、`theme::rgba_with_alpha(x, 0.06)`、
//! `token.list_hover`……同一个"鼠标悬停"在不同插件里有四种灰度；"禁用"有的降到
//! 0.4、有的 0.5、有的干脆不改只把文字调灰。
//!
//! 这里只回答一个问题：**这个状态下，底色 / 文字 / 描边分别取哪个 token**。
//! 组件拿到结果自己去 `Styled`，不强制任何版式。
//!
//! ```ignore
//! let state = if disabled { InteractState::Disabled } else if selected { InteractState::Selected } else { InteractState::Rest };
//! let row = interaction::apply(div().id("row"), state, cx);
//! ```

use gpui::{App, Div, Hsla, Styled};

use crate::token::tokens;

/// 一个可交互表面的视觉状态。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InteractState {
    /// 常态。
    Rest,
    /// 指针悬停。
    Hover,
    /// 按下（鼠标左键已按住）。
    Active,
    /// 被选中（当前项 / 已勾选）。
    Selected,
    /// 键盘焦点可见（Tab 走到这里）。
    FocusVisible,
    /// 禁用：降透明度，且不给 hover 反馈。
    Disabled,
    /// 加载中：内容仍在但不可操作，文字降一级。
    Loading,
}

impl InteractState {
    /// 这个状态下是否应该响应点击。
    pub fn is_interactive(self) -> bool {
        !matches!(self, Self::Disabled | Self::Loading)
    }

    /// 整体不透明度（`Disabled` / `Loading` 才降到 1 以下）。
    pub fn alpha(self) -> f32 {
        match self {
            Self::Rest | Self::Hover | Self::Active | Self::Selected | Self::FocusVisible => 1.0,
            Self::Disabled => 0.45,
            Self::Loading => 0.6,
        }
    }
}

/// 整体不透明度。`apply` 已经用了它，单独取值时用这个。
pub fn alpha(state: InteractState) -> f32 {
    state.alpha()
}

/// 底色。`Rest` / `FocusVisible` 不铺底（焦点只加描边，不改变背景）。
pub fn surface(state: InteractState, cx: &App) -> Hsla {
    let t = tokens(cx);
    match state {
        InteractState::Rest
        | InteractState::FocusVisible
        | InteractState::Disabled
        | InteractState::Loading => t.transparent,
        InteractState::Hover => t.surface_hover,
        InteractState::Active => t.surface_active,
        InteractState::Selected => t.accent_tint,
    }
}

/// 文字色。选中态用强调色，禁用态用 `foreground_disabled`。
pub fn text(state: InteractState, cx: &App) -> Hsla {
    let t = tokens(cx);
    match state {
        InteractState::Rest
        | InteractState::Hover
        | InteractState::Active
        | InteractState::FocusVisible => t.foreground,
        InteractState::Selected => t.accent,
        InteractState::Disabled => t.foreground_disabled,
        InteractState::Loading => t.muted_foreground,
    }
}

/// 描边色。只有按下 / 选中 / 焦点可见三种状态有实描边。
pub fn border(state: InteractState, cx: &App) -> Hsla {
    let t = tokens(cx);
    match state {
        InteractState::Active => t.border_strong,
        InteractState::Selected => t.list_active_border,
        InteractState::FocusVisible => t.border_focus,
        InteractState::Rest
        | InteractState::Hover
        | InteractState::Disabled
        | InteractState::Loading => t.transparent,
    }
}

/// 把某状态的三件套一次性套到一个 `Div` 上。
///
/// 注意：`hover` / 按下这种**瞬时**状态在 GPUI 里要靠 `.hover()` / `.active()`
/// 在回调里改样式，本函数只负责"渲染这一帧时它处于什么状态"。
pub fn apply(element: Div, state: InteractState, cx: &App) -> Div {
    element
        .bg(surface(state, cx))
        .text_color(text(state, cx))
        .border_color(border(state, cx))
        .opacity(alpha(state))
}

#[cfg(test)]
mod tests {
    use super::InteractState;

    #[test]
    fn only_disabled_and_loading_should_block_clicks() {
        assert!(InteractState::Rest.is_interactive());
        assert!(InteractState::Selected.is_interactive());
        assert!(!InteractState::Disabled.is_interactive());
        assert!(!InteractState::Loading.is_interactive());
    }

    #[test]
    fn disabled_is_the_most_transparent_state() {
        assert!(InteractState::Disabled.alpha() < InteractState::Loading.alpha());
        assert!(InteractState::Loading.alpha() < InteractState::Rest.alpha());
    }
}
