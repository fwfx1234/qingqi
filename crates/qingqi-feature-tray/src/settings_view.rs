//! 托盘配置界面（设计稿 `20` 托盘设置层）
//!
//! 三组结构：`网速` / `明细` / `高级`；组标题 mono 小字；数字项用
//! NumberInput（即时生效，范围外自动钳制）；底部只写「修改即时生效，
//! 无保存按钮」，不设操作区。
//!
//! GPUI 内联视图，通过 `Plugin::settings_view()` 暴露。

use std::sync::Arc;

use gpui::{
    AnyElement, App, AppContext, Context, Entity, IntoElement, ParentElement as _, Render, Styled,
    Subscription, Window, div, prelude::FluentBuilder, px,
};

use qingqi_ui::components::divider::Divider;
use qingqi_ui::components::input::{InputState, NumberInput};
use qingqi_ui::components::scroll::ScrollbarExt;
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::components::styled::Size;
use qingqi_ui::components::switch::Switch;
use qingqi_ui::components::theme::Theme;

use qingqi_plugin::plugin::{InlineView, PluginId};
use qingqi_ui::ui::components::{SegItem, Segmented, settings_row};
use qingqi_ui::ui::font_mono;
use qingqi_ui::{theme, ui};

use crate::{
    service::NetworkSpeedService,
    settings::{NetworkSpeedDisplayMode, NetworkSpeedTextMode},
};

// ── InlineView 包装器 ──

pub struct SettingsPanel {
    view: Entity<SettingsView>,
    plugin_id: PluginId,
}

impl InlineView for SettingsPanel {
    fn plugin_id(&self) -> PluginId {
        self.plugin_id.clone()
    }

    fn title(&self) -> std::sync::Arc<str> {
        "托盘设置".into()
    }

    fn render(&mut self, window: &mut Window, cx: &mut App) -> AnyElement {
        // NumberInput 的 InputState 需要 window 才能创建，这里借 InlineView
        // 的 render 时机懒初始化（§9 自检清单：不在 SettingsView::render 里
        // 创建实体）。
        self.view
            .update(cx, |view, cx| view.ensure_inputs(window, cx));
        self.view.clone().into_any_element()
    }

    fn on_close(&mut self) {}
}

// ── GPUI 视图 ──

pub struct SettingsView {
    service: Arc<NetworkSpeedService>,
    interval_input: Option<Entity<InputState>>,
    popup_width_input: Option<Entity<InputState>>,
    max_interfaces_input: Option<Entity<InputState>>,
    input_subs: Vec<Subscription>,
    message: String,
}

impl SettingsView {
    pub fn new(service: Arc<NetworkSpeedService>) -> Self {
        Self {
            service,
            interval_input: None,
            popup_width_input: None,
            max_interfaces_input: None,
            input_subs: Vec::new(),
            message: String::new(),
        }
    }

    pub fn new_panel(
        service: Arc<NetworkSpeedService>,
        cx: &mut App,
        plugin_id: PluginId,
    ) -> SettingsPanel {
        let view = cx.new(|_cx| SettingsView::new(service));
        SettingsPanel { view, plugin_id }
    }

    fn settings(&self) -> crate::settings::NetworkSpeedSettings {
        self.service.settings()
    }

    // ── 数字输入框懒初始化（设计稿 20：刷新间隔 ms / 弹窗宽度 px）──

    fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let mut created = false;
        let s = self.settings();

        if self.interval_input.is_none() {
            let state = cx.new(|cx| {
                InputState::new(window, cx)
                    .placeholder(&s.network_speed_update_interval_ms.to_string())
            });
            state.update(cx, |state, cx| {
                state.set_value(&s.network_speed_update_interval_ms.to_string(), window, cx);
            });
            self.interval_input = Some(state);
            created = true;
        }

        if self.popup_width_input.is_none() {
            let state =
                cx.new(|cx| InputState::new(window, cx).placeholder(&s.popup_width.to_string()));
            state.update(cx, |state, cx| {
                state.set_value(&s.popup_width.to_string(), window, cx);
            });
            self.popup_width_input = Some(state);
            created = true;
        }

        if self.max_interfaces_input.is_none() {
            let state = cx.new(|cx| {
                InputState::new(window, cx).placeholder(&s.network_speed_max_interfaces.to_string())
            });
            state.update(cx, |state, cx| {
                state.set_value(&s.network_speed_max_interfaces.to_string(), window, cx);
            });
            self.max_interfaces_input = Some(state);
            created = true;
        }

        if created {
            self.attach_input_subs(cx);
        }
    }

    fn attach_input_subs(&mut self, cx: &mut Context<Self>) {
        self.input_subs.clear();

        if let Some(input) = &self.interval_input {
            let sub = cx.observe(input, |this, input, cx| {
                let text = input.read(cx).value().trim().to_string();
                let Ok(value) = text.parse::<u64>() else {
                    return; // 输入中间态（空/半截数字）不写设置
                };
                let clamped = value.clamp(500, 5000);
                let _ = this.service.set_network_speed_update_interval_ms(clamped);
                this.message = format!("刷新间隔已更新为 {clamped} ms");
                cx.notify();
            });
            self.input_subs.push(sub);
        }

        if let Some(input) = &self.popup_width_input {
            let sub = cx.observe(input, |this, input, cx| {
                let text = input.read(cx).value().trim().to_string();
                let Ok(value) = text.parse::<u32>() else {
                    return;
                };
                let clamped = value.clamp(280, 600);
                let _ = this.service.set_popup_size(clamped, 360);
                this.message = format!("弹窗宽度已更新为 {clamped} px");
                cx.notify();
            });
            self.input_subs.push(sub);
        }

        if let Some(input) = &self.max_interfaces_input {
            let sub = cx.observe(input, |this, input, cx| {
                let text = input.read(cx).value().trim().to_string();
                let Ok(value) = text.parse::<u8>() else {
                    return;
                };
                let clamped = value.min(10);
                let _ = this.service.set_network_speed_max_interfaces(clamped);
                this.message = format!("最大网卡数已更新为 {clamped}");
                cx.notify();
            });
            self.input_subs.push(sub);
        }
    }

    // ── 辅助 setter ──

    fn set_visible(&mut self, visible: bool) {
        let _ = self.service.set_network_speed_visible(visible);
    }

    fn set_display_mode(&mut self, mode: NetworkSpeedDisplayMode) {
        let _ = self.service.set_network_speed_display_mode(mode);
    }

    fn set_text_mode(&mut self, mode: NetworkSpeedTextMode) {
        let _ = self.service.set_network_speed_text_mode(mode);
    }

    fn set_show_totals(&mut self, show: bool) {
        let _ = self.service.set_network_speed_show_totals(show);
    }

    fn set_show_interfaces(&mut self, show: bool) {
        let _ = self.service.set_network_speed_show_interfaces(show);
    }

    fn set_public_ip_enabled(&mut self, enabled: bool) {
        let _ = self.service.set_public_ip_enabled(enabled);
    }
}

impl Render for SettingsView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let s = self.settings();
        let entity = cx.entity();
        let t = Theme::global(cx);
        let message = self.message.clone();

        div()
            .size_full()
            .flex()
            .flex_col()
            .bg(t.background)
            .font_family(ui::font_ui())
            .text_color(t.foreground)
            .child(
                // 内容区 - 可滚动（设计稿 20：三组结构，无卡片底）
                div()
                    .flex_1()
                    .min_w_0()
                    .overflow_y_scrollbar()
                    .px(theme::space_5())
                    .py(theme::space_4())
                    .flex()
                    .flex_col()
                    // ── 网速 ──
                    .child(group_title("网速", cx))
                    .child(settings_row(
                        "启用网速显示",
                        "",
                        toggle(
                            entity.clone(),
                            cx,
                            "speed-visible",
                            s.network_speed_visible,
                            SettingsView::set_visible,
                        ),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "展示模式",
                        "最小单位 KB，超过 999 自动进位到 MB / GB",
                        text_mode_segment(entity.clone(), s.network_speed_text_mode),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "样式",
                        "",
                        display_mode_segment(entity.clone(), s.network_speed_display_mode),
                        cx,
                    ))
                    .child(group_gap())
                    // ── 明细 ──
                    .child(group_title("明细", cx))
                    .child(settings_row(
                        "展示各活跃网络接口速率",
                        "",
                        toggle(
                            entity.clone(),
                            cx,
                            "show-interfaces",
                            s.network_speed_show_interfaces,
                            SettingsView::set_show_interfaces,
                        ),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "展示累计接收和发送量",
                        "",
                        toggle(
                            entity.clone(),
                            cx,
                            "show-totals",
                            s.network_speed_show_totals,
                            SettingsView::set_show_totals,
                        ),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "最大网卡数",
                        "",
                        number_field(self.max_interfaces_input.as_ref(), "个", 0.0, 10.0, 1.0, cx),
                        cx,
                    ))
                    .child(group_gap())
                    // ── 高级 ──
                    .child(group_title("高级", cx))
                    .child(settings_row(
                        "显示公网 IP",
                        "开启后向 ipify.org 请求一次外网地址",
                        toggle(
                            entity.clone(),
                            cx,
                            "public-ip-enabled",
                            s.public_ip_enabled,
                            SettingsView::set_public_ip_enabled,
                        ),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "刷新间隔",
                        "最低 500 毫秒",
                        number_field(self.interval_input.as_ref(), "ms", 500.0, 5000.0, 500.0, cx),
                        cx,
                    ))
                    .child(Divider::horizontal().color(ui::border_light(cx)))
                    .child(settings_row(
                        "弹窗宽度",
                        "范围 280–600",
                        number_field(
                            self.popup_width_input.as_ref(),
                            "px",
                            280.0,
                            600.0,
                            20.0,
                            cx,
                        ),
                        cx,
                    ))
                    // 底部说明（设计稿 20）：修改即时生效，无保存按钮
                    .child(
                        div()
                            .pt(theme::space_5())
                            .text_size(px(12.0))
                            .text_color(t.muted_foreground)
                            .child("修改即时生效，无保存按钮"),
                    )
                    .when(!message.is_empty(), |el| {
                        el.child(
                            div()
                                .pt(theme::space_2())
                                .text_size(theme::font_size_caption())
                                .text_color(t.muted_foreground)
                                .child(message.clone()),
                        )
                    }),
            )
    }
}

// ── 辅助控件 ──

/// 组标题：mono 10.5 小字（设计稿 20）。
fn group_title(label: &str, cx: &App) -> impl IntoElement {
    div()
        .pb(theme::space_2())
        .font_family(font_mono())
        .text_size(px(10.5))
        .text_color(Theme::global(cx).muted_foreground)
        .child(label.to_string())
}

fn group_gap() -> impl IntoElement {
    div().h(theme::space_5())
}

fn toggle(
    entity: Entity<SettingsView>,
    _cx: &App,
    id: &'static str,
    value: bool,
    apply: fn(&mut SettingsView, bool),
) -> impl IntoElement {
    Switch::new(id)
        .checked(value)
        .on_click(move |checked, _window, cx| {
            entity.update(cx, |this, cx| {
                apply(this, *checked);
                cx.notify();
            });
        })
}

fn display_mode_segment(
    entity: Entity<SettingsView>,
    current: NetworkSpeedDisplayMode,
) -> impl IntoElement {
    let modes = [
        NetworkSpeedDisplayMode::TextOnly,
        NetworkSpeedDisplayMode::IconOnly,
        NetworkSpeedDisplayMode::IconAndText,
    ];
    let items: Vec<SegItem> = [
        ("text", "文字"),
        ("icon", "图标"),
        ("icon-text", "图标 + 文字"),
    ]
    .into_iter()
    .map(|(id, label)| SegItem::new(id, label))
    .collect();
    let selected = modes.iter().position(|mode| *mode == current).unwrap_or(0);
    Segmented::new("tray-display-mode")
        .items(items)
        .selected(selected)
        .on_change(move |index, _window, cx| {
            if let Some(&mode) = modes.get(index) {
                entity.update(cx, |this, cx| {
                    this.set_display_mode(mode);
                    cx.notify();
                });
            }
        })
}

fn text_mode_segment(
    entity: Entity<SettingsView>,
    current: NetworkSpeedTextMode,
) -> impl IntoElement {
    let modes = [
        NetworkSpeedTextMode::DownloadOnly,
        NetworkSpeedTextMode::UploadOnly,
        NetworkSpeedTextMode::Both,
        NetworkSpeedTextMode::Dominant,
    ];
    let items: Vec<SegItem> = [
        ("download", "下载"),
        ("upload", "上传"),
        ("both", "双向"),
        ("dominant", "主速优先"),
    ]
    .into_iter()
    .map(|(id, label)| SegItem::new(id, label))
    .collect();
    let selected = modes.iter().position(|mode| *mode == current).unwrap_or(0);
    Segmented::new("tray-text-mode")
        .items(items)
        .selected(selected)
        .on_change(move |index, _window, cx| {
            if let Some(&mode) = modes.get(index) {
                entity.update(cx, |this, cx| {
                    this.set_text_mode(mode);
                    cx.notify();
                });
            }
        })
}

fn number_field(
    state: Option<&Entity<InputState>>,
    unit: &'static str,
    min: f64,
    max: f64,
    step: f64,
    cx: &App,
) -> impl IntoElement {
    let t = Theme::global(cx);
    div()
        .flex()
        .items_center()
        .gap(px(8.0))
        .child(div().w(px(104.0)).when_some(state, |el, state| {
            el.child(
                NumberInput::new(state)
                    .min(min)
                    .max(max)
                    .step(step)
                    .with_size(Size::Small),
            )
        }))
        .child(
            div()
                .font_family(font_mono())
                .text_size(theme::font_size_caption())
                .text_color(t.muted_foreground)
                .child(unit),
        )
}
