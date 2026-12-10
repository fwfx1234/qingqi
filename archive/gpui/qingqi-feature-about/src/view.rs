use gpui::{App, Context, IntoElement, ParentElement, Render, Styled, Window, div, px};

use qingqi_ui::ui::components::{form_row, form_row_hint};
use qingqi_ui::{theme, ui, ui::font_mono};

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

pub struct AboutView;

impl Render for AboutView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = qingqi_ui::components::theme::Theme::global(cx);

        div()
            .size_full()
            .bg(t.background)
            .font_family(ui::font_ui())
            .text_color(t.foreground)
            .flex()
            .items_center()
            .justify_center()
            .p_4()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .items_center()
                    .gap(px(12.0))
                    .child(
                        div()
                            .rounded(px(16.0))
                            .overflow_hidden()
                            .child(ui::icon_element(
                                "app-icon.svg",
                                ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Amber),
                                72.0,
                            )),
                    )
                    .child(
                        div()
                            .text_size(px(24.0))
                            .font_weight(gpui::FontWeight::BOLD)
                            .child("启程 (Qingqi)"),
                    )
                    .child(
                        div()
                            .text_size(px(13.0))
                            .text_color(t.muted_foreground)
                            .child(format!("版本 {APP_VERSION}")),
                    )
                    .child(
                        div()
                            .text_size(px(12.0))
                            .text_color(t.muted_foreground)
                            .font_family(font_mono())
                            .child("Rust + GPUI"),
                    )
                    .child(
                        ui::ui_card(cx)
                            .w(px(420.0))
                            .py(px(10.0))
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(t.muted_foreground)
                                    .child("基于 Rust + GPUI 的桌面工具箱"),
                            ),
                    )
                    .child(about_card(
                        "技术栈",
                        div()
                            .flex()
                            .flex_col()
                            .child(form_row("UI 框架", mono_value("GPUI 0.2.2", cx), cx))
                            .child(form_row(
                                "渲染后端",
                                mono_value("macos-blade (Metal)", cx),
                                cx,
                            ))
                            .child(form_row("数据库", mono_value("SQLite (rusqlite)", cx), cx))
                            .child(form_row("序列化", mono_value("serde / serde_json", cx), cx))
                            .child(form_row(
                                "日志",
                                mono_value("tracing / tracing-subscriber", cx),
                                cx,
                            )),
                        cx,
                    ))
                    .child(about_card(
                        "架构概览",
                        div()
                            .flex()
                            .flex_col()
                            .child(form_row_hint(
                                "插件系统",
                                "运行时/会话两层架构，插件静态注册，按需创建窗口",
                                div(),
                                cx,
                            ))
                            .child(form_row_hint(
                                "命令系统",
                                "统一搜索评分引擎，覆盖插件命令与应用索引",
                                div(),
                                cx,
                            ))
                            .child(form_row_hint(
                                "平台抽象",
                                "剪贴板、文件系统、进程管理抽象层",
                                div(),
                                cx,
                            ))
                            .child(form_row_hint(
                                "主题系统",
                                "设计令牌驱动的亮色/暗色主题，35+ 语义色",
                                div(),
                                cx,
                            )),
                        cx,
                    ))
                    .child(ui::status_bar(
                        format!("启程 (Qingqi) v{APP_VERSION} · Rust + GPUI"),
                        t.muted_foreground,
                        cx,
                    )),
            )
    }
}

/// 一块分组卡片：外壳统一走 `ui::ui_card`，标题色是本插件的品牌强调色。
fn about_card(title: &'static str, children: impl IntoElement, cx: &App) -> impl IntoElement {
    ui::ui_card(cx)
        .w(px(420.0))
        .flex()
        .flex_col()
        .gap_3()
        .child(
            div()
                .text_size(px(15.0))
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .text_color(theme::accent_color(
                    qingqi_plugin::plugin_spec::PluginAccent::Amber,
                ))
                .child(title),
        )
        .child(children)
}

/// 技术栈值的等宽文本。
fn mono_value(value: &'static str, cx: &App) -> impl IntoElement {
    div()
        .text_size(px(13.0))
        .font_family(font_mono())
        .text_color(ui::text_primary(cx))
        .child(value)
}
