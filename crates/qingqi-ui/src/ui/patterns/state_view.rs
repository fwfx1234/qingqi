//! 状态视图（StateView）：加载中 / 空 / 出错三态统一入口。
//!
//! 仓库里原本有三套分散实现（`empty_state` / `loading_state` + `error_state` /
//! `ui_empty_state`），各插件还各自手写了一份"居中图标 + 文案"的空态。
//! 这里把三态收进一个枚举，调用方只描述"现在是什么状态"，不再关心版式。
//!
//! 收敛自 clipboard 历史空态、json-parser 空态、qr-code 两处空态、http-capture 详情空态。

use std::rc::Rc;

use gpui::{AnyElement, App, ClickEvent, IntoElement, SharedString, Window};

use crate::ui::components::empty_state::empty_state;
use crate::ui::components::states::{error_state, loading_state};

type RetryHandler = Rc<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// 内容区的三种"没有正式内容"的状态。
pub enum ViewState {
    /// 正在加载（骨架屏 + 提示文案）。
    Loading(SharedString),
    /// 空（还没有数据）。
    Empty {
        /// 图标资源名（见 `ui::icon_element`）。
        icon: &'static str,
        title: SharedString,
        description: SharedString,
    },
    /// 出错。给了 `on_retry` 才渲染"重试"按钮——不做点了没反应的假按钮。
    Error {
        reason: SharedString,
        on_retry: Option<RetryHandler>,
    },
}

impl ViewState {
    pub fn loading(hint: impl Into<SharedString>) -> Self {
        Self::Loading(hint.into())
    }

    pub fn empty(
        icon: &'static str,
        title: impl Into<SharedString>,
        description: impl Into<SharedString>,
    ) -> Self {
        Self::Empty {
            icon,
            title: title.into(),
            description: description.into(),
        }
    }

    pub fn error(reason: impl Into<SharedString>) -> Self {
        Self::Error {
            reason: reason.into(),
            on_retry: None,
        }
    }

    pub fn retryable(
        reason: impl Into<SharedString>,
        on_retry: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        Self::Error {
            reason: reason.into(),
            on_retry: Some(Rc::new(on_retry)),
        }
    }
}

/// 渲染一个状态视图（撑满父容器并居中）。
pub fn state_view(state: ViewState, cx: &App) -> AnyElement {
    match state {
        ViewState::Loading(hint) => loading_state(hint, cx).into_any_element(),
        ViewState::Empty {
            icon,
            title,
            description,
        } => empty_state(icon, title, description, cx).into_any_element(),
        ViewState::Error {
            reason,
            on_retry: Some(retry),
        } => error_state(
            reason,
            move |event, window, cx| retry(event, window, cx),
            cx,
        )
        .into_any_element(),
        ViewState::Error {
            reason,
            on_retry: None,
        } => empty_state("circle_alert", "出错了", reason, cx).into_any_element(),
    }
}
