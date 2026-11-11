//! 设置抽屉（SettingsSheet）：`Sheet` + 分组标题 + 保存/取消页脚。
//!
//! 它不是一个新组件，而是「设置表单放进抽屉」这一固定组合的封装：
//! 分组之间的间距、页脚按钮的位置、滚动区的内边距，都不该由每个插件重新决定。
//!
//! 收敛自 download-manager 的设置伪层、tray 的设置页、clipboard 的设置页。

use std::rc::Rc;

use crate::layer::{Layer, Sheet};
use gpui::{
    AnyElement, App, IntoElement, ParentElement, Pixels, SharedString, Styled, Window, div, px,
};

use crate::components::button::{Button, ButtonVariant, ButtonVariants};
use crate::theme;
use crate::ui;

type DismissHandler = Rc<dyn Fn(&mut Window, &mut App)>;

/// 一个设置抽屉。
pub struct SettingsSheet {
    id: SharedString,
    title: SharedString,
    subtitle: Option<SharedString>,
    width: Pixels,
    sections: Vec<(Option<SharedString>, AnyElement)>,
    footer: Option<AnyElement>,
    dismiss_on_backdrop: bool,
    on_dismiss: Option<DismissHandler>,
}

impl SettingsSheet {
    /// 默认 420 宽（与 `Modal` 同一档）。
    pub fn new(id: impl Into<SharedString>, title: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            subtitle: None,
            width: px(420.0),
            sections: Vec::new(),
            footer: None,
            dismiss_on_backdrop: true,
            on_dismiss: None,
        }
    }

    pub fn width(mut self, width: Pixels) -> Self {
        self.width = width;
        self
    }

    pub fn subtitle(mut self, subtitle: impl Into<SharedString>) -> Self {
        self.subtitle = Some(subtitle.into());
        self
    }

    /// 追加一个带标题的分组。
    pub fn section(mut self, title: impl Into<SharedString>, content: impl IntoElement) -> Self {
        self.sections
            .push((Some(title.into()), content.into_any_element()));
        self
    }

    /// 追加一个不带标题的分组（比如只有一行开关）。
    pub fn plain(mut self, content: impl IntoElement) -> Self {
        self.sections.push((None, content.into_any_element()));
        self
    }

    pub fn footer(mut self, footer: impl IntoElement) -> Self {
        self.footer = Some(footer.into_any_element());
        self
    }

    /// 标准页脚：左「取消」右「保存」。
    pub fn save_cancel(
        mut self,
        on_save: impl Fn(&mut Window, &mut App) + 'static,
        on_cancel: impl Fn(&mut Window, &mut App) + 'static,
    ) -> Self {
        let save = Rc::new(on_save);
        let cancel = Rc::new(on_cancel);
        self.footer = Some(
            div()
                .w_full()
                .flex()
                .items_center()
                .justify_end()
                .gap(theme::space_2())
                .child(
                    Button::new("settings-sheet-cancel")
                        .label("取消")
                        .with_variant(ButtonVariant::Secondary)
                        .on_click(move |_, window, cx| cancel(window, cx)),
                )
                .child(
                    Button::new("settings-sheet-save")
                        .label("保存")
                        .with_variant(ButtonVariant::Primary)
                        .on_click(move |_, window, cx| save(window, cx)),
                )
                .into_any_element(),
        );
        self
    }

    pub fn dismiss_on_backdrop(mut self, yes: bool) -> Self {
        self.dismiss_on_backdrop = yes;
        self
    }

    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }
}

/// 转成一层。需要 `cx` 取 token，所以是函数而非 `From`。
pub fn settings_sheet(sheet: SettingsSheet, cx: &App) -> Layer {
    let SettingsSheet {
        id,
        title,
        subtitle,
        width,
        sections,
        footer,
        dismiss_on_backdrop,
        on_dismiss,
    } = sheet;

    let mut body = div().flex().flex_col().gap(theme::space_4());
    for (section_title, content) in sections {
        let mut block = div().flex().flex_col().gap(theme::space_2());
        if let Some(section_title) = section_title {
            block = block.child(
                div()
                    .text_size(theme::font_size_caption())
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .text_color(ui::text_tertiary(cx))
                    .child(section_title),
            );
        }
        body = body.child(block.child(content));
    }

    let mut layer = Sheet::new(id).title(title).width(width).content(body);
    if let Some(subtitle) = subtitle {
        layer = layer.subtitle(subtitle);
    }
    if let Some(footer) = footer {
        layer = layer.footer(footer);
    }
    let mut layer = layer.dismiss_on_backdrop(dismiss_on_backdrop);
    if let Some(dismiss) = on_dismiss {
        layer = layer.on_dismiss(move |window, cx| dismiss(window, cx));
    }
    layer.into()
}
