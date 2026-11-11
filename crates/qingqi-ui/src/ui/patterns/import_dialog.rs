//! 导入弹层（ImportDialog）：粘贴区 + 解析结果预览 + 取消/导入。
//!
//! 收敛自 api-debugger 的 cURL 导入（`dialogs.rs`）。这不是通用组件的堆砌，
//! 而是"导入一种文本格式"这一套固定交互：上方说明 → 中间多行粘贴框 →
//! 下方解析结果（可空）→ 页脚取消/导入。

use std::rc::Rc;

use crate::layer::{Layer, Modal};
use gpui::{
    AnyElement, App, Entity, IntoElement, ParentElement, SharedString, Styled, Window, div, px,
};

use crate::components::input::{Input, InputState};
use crate::theme;
use crate::ui;

type ClickHandler = Rc<dyn Fn(&mut Window, &mut App)>;

/// 一个导入对话框。
pub struct ImportDialog {
    id: SharedString,
    title: SharedString,
    hint: Option<SharedString>,
    input: Entity<InputState>,
    preview: Option<AnyElement>,
    primary_label: SharedString,
    on_import: Option<ClickHandler>,
    on_cancel: Option<ClickHandler>,
}

impl ImportDialog {
    pub fn new(
        id: impl Into<SharedString>,
        title: impl Into<SharedString>,
        input: Entity<InputState>,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            hint: None,
            input,
            preview: None,
            primary_label: "导入".into(),
            on_import: None,
            on_cancel: None,
        }
    }

    pub fn hint(mut self, hint: impl Into<SharedString>) -> Self {
        self.hint = Some(hint.into());
        self
    }

    /// 解析结果的预览区（解析前不传即可）。
    pub fn preview(mut self, preview: impl IntoElement) -> Self {
        self.preview = Some(preview.into_any_element());
        self
    }

    pub fn primary_label(mut self, label: impl Into<SharedString>) -> Self {
        self.primary_label = label.into();
        self
    }

    pub fn on_import(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_import = Some(Rc::new(f));
        self
    }

    pub fn on_cancel(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_cancel = Some(Rc::new(f));
        self
    }
}

/// 转成一层。需要 `cx` 取 token，所以是函数而非 `From`。
pub fn import_dialog(dialog: ImportDialog, cx: &App) -> Layer {
    let ImportDialog {
        id,
        title,
        hint,
        input,
        preview,
        primary_label,
        on_import,
        on_cancel,
    } = dialog;

    let mut body = div().flex().flex_col().gap(theme::space_3());
    if let Some(hint) = hint {
        body = body.child(
            div()
                .text_size(theme::font_size_caption())
                .text_color(ui::text_tertiary(cx))
                .child(hint),
        );
    }
    body = body.child(
        div()
            .h(px(150.0))
            .p(theme::space_2())
            .rounded(theme::radius_md())
            .bg(ui::bg_subtle(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .child(
                Input::new(&input)
                    .h_full()
                    .appearance(false)
                    .bordered(false),
            ),
    );
    if let Some(preview) = preview {
        body = body.child(preview);
    }

    let mut modal =
        Modal::new(id)
            .title(title)
            .content(body)
            .primary(primary_label, move |_, window, cx| {
                if let Some(import) = &on_import {
                    import(window, cx);
                }
            });
    let cancel: ClickHandler = Rc::new(move |window, cx| {
        if let Some(cancel) = &on_cancel {
            cancel(window, cx);
        }
    });
    let cancel_btn = cancel.clone();
    let cancel_dismiss = cancel.clone();
    modal = modal
        .secondary("取消", move |_, window, cx| cancel_btn(window, cx))
        .on_dismiss(move |window, cx| cancel_dismiss(window, cx));
    modal.into()
}
