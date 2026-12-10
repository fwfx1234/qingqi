//! 列表行（ListRow）：图标 + 标题/副标题 + 右侧元信息 + 选中态。
//!
//! 收敛自 quick-launch 的行、ssh 的侧栏与文件行、clipboard 的历史行。
//! 返回 `Stateful<Div>`，调用方可以继续 `.on_click()` / `.on_mouse_down()`。

use gpui::InteractiveElement as _;
use gpui::prelude::FluentBuilder as _;

use gpui::{AnyElement, App, ElementId, ParentElement, SharedString, Stateful, Styled, div, px};

use crate::theme;
use crate::ui;
use crate::ui::interaction::{self, InteractState};

/// 构建一行。`icon` 传图标资源名（见 [`ui::icon_element`]）。
pub fn list_row(
    id: impl Into<ElementId>,
    icon: Option<&str>,
    title: impl Into<SharedString>,
    subtitle: Option<SharedString>,
    meta: Option<AnyElement>,
    selected: bool,
    cx: &App,
) -> Stateful<gpui::Div> {
    let t = crate::token::tokens(cx);
    let title = title.into();
    let state = if selected {
        InteractState::Selected
    } else {
        InteractState::Rest
    };
    // 选中底色统一取 `interaction`，不再各插件自己调 accent 的 alpha。
    let selected_bg = interaction::surface(state, cx);
    let hover_bg = t.surface_hover;

    let mut row = div()
        .id(id)
        .w_full()
        .min_h(px(if subtitle.is_some() { 46.0 } else { 32.0 }))
        .px(theme::space_2())
        .py(px(4.0))
        .flex()
        .items_center()
        .gap(theme::space_2())
        .rounded(theme::radius_sm())
        .cursor_pointer()
        .when(selected, |this| this.bg(selected_bg))
        .when(!selected, |this| {
            this.hover(move |style| style.bg(hover_bg))
        });

    if let Some(icon) = icon {
        row = row.child(div().size(px(16.0)).flex_none().child(ui::icon_element(
            icon,
            ui::text_secondary(cx).into(),
            16.0,
        )));
    }

    let mut text = div()
        .flex_1()
        .min_w(px(0.0))
        .flex()
        .flex_col()
        .gap(px(1.0))
        .child(
            div()
                .text_size(theme::font_size_body())
                .text_color(ui::text_primary(cx))
                .truncate()
                .child(title),
        );
    if let Some(subtitle) = subtitle {
        text = text.child(
            div()
                .text_size(theme::font_size_caption())
                .text_color(ui::text_tertiary(cx))
                .truncate()
                .child(subtitle),
        );
    }
    row = row.child(text);

    if let Some(meta) = meta {
        row = row.child(div().flex_none().child(meta));
    }
    row
}
