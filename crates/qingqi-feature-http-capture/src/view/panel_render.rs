//! 各功能面板的元素渲染。

use gpui::{
    App, AppContext, Context, InteractiveElement, IntoElement, ParentElement,
    Styled, Window, div, px,
};
use qingqi_ui::components::input::InputState;
use qingqi_ui::ui;

use super::*;

impl CaptureView {
    pub(super) fn render_tree_view(
        &self,
        selected_id: Option<i64>,
        dark: bool,
        cx: &mut Context<Self>,
    ) -> gpui::AnyElement {
        let rows = self.tree_rows.clone();
        let expanded = self.tree_expanded.clone();

        if rows.is_empty() {
            return div()
                .flex_1()
                .min_h(px(0.0))
                .flex()
                .items_center()
                .justify_center()
                .child(components::empty_state(
                    "icons/capture.svg",
                    "暂无树形数据",
                    "树形视图下暂无可显示的请求",
                    cx,
                ))
                .into_any_element();
        }

        div()
            .flex_1()
            .min_h(px(0.0))
            .flex()
            .flex_col()
            .child(
                div()
                    .flex_1()
                    .min_h(px(0.0))
                    .overflow_y_scrollbar()
                    .children(rows.iter().filter_map(|row| {
                        if row.is_domain {
                            let is_expanded = expanded.contains(&row.node_id);
                            let node_id = row.node_id.clone();
                            let display = row.display.clone();
                            Some(
                                div()
                                    .id(SharedString::from(format!("tree-domain-{}", &node_id)))
                                    .h(px(28.0))
                                    .px_3()
                                    .pl(px(8.0))
                                    .bg(ui::bg_subtle(cx))
                                    .hover(|s| s.bg(ui::bg_hover(cx)).cursor_pointer())
                                    .flex()
                                    .items_center()
                                    .gap_1()
                                    .text_size(px(11.0))
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.toggle_tree_node(node_id.clone(), cx);
                                    }))
                                    .child(
                                        div()
                                            .w(px(12.0))
                                            .text_size(px(9.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(if is_expanded { "▼" } else { "▶" }),
                                    )
                                    .child(
                                        div()
                                            .font_weight(gpui::FontWeight::SEMIBOLD)
                                            .text_color(ui::text_primary(cx))
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(display),
                                    ),
                            )
                        } else {
                            let domain_idx = rows.iter().position(|r| r.node_id == row.node_id && !r.is_domain);
                            let domain = domain_idx.and_then(|idx| {
                                rows[..idx].iter().rev().find(|r| r.is_domain)
                            })?;
                            let domain_id = &domain.node_id;
                            if !expanded.contains(domain_id) {
                                return None;
                            }
                            let ex_id = row.exchange_id?;
                            let is_selected = selected_id == Some(ex_id);
                            let display = row.display.clone();
                            let method_color = if display.starts_with("GET") {
                                theme::http_method_color("GET", dark)
                            } else if display.starts_with("POST") {
                                theme::http_method_color("POST", dark)
                            } else if display.starts_with("PUT") {
                                theme::http_method_color("PUT", dark)
                            } else if display.starts_with("DELETE") {
                                theme::http_method_color("DELETE", dark)
                            } else {
                                theme::http_method_color("GET", dark)
                            };
                            Some(
                                div()
                                    .id(("tree-req", ex_id as u64))
                                    .h(px(26.0))
                                    .px_3()
                                    .pl(px(28.0))
                                    .bg(if is_selected {
                                        tokens(cx).primary
                                    } else {
                                        ui::bg_surface(cx)
                                    })
                                    .hover(|s| s.bg(ui::bg_hover(cx)).cursor_pointer())
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .text_size(px(11.0))
                                    .font_family(font_mono())
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.select_exchange(ex_id, cx);
                                    }))
                                    .child(
                                        div()
                                            .text_color(method_color)
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(display),
                                    ),
                            )
                        }
                    })),
            )
            .into_any_element()
    }

    pub(super) fn render_performance_panel(&self, cx: &App) -> gpui::AnyElement {
        let stats = match &self.performance_stats {
            Some(s) => s.clone(),
            None => {
                return div()
                    .rounded(theme::radius_lg())
                    .bg(ui::bg_surface(cx))
                    .border_1()
                    .border_color(ui::border_light(cx))
                    .p_4()
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(px(12.0))
                    .text_color(ui::text_tertiary(cx))
                    .child("正在加载性能数据...")
                    .into_any_element();
            }
        };

        let total_requests = stats.total_requests;
        let error_rate_pct = stats.error_rate * 100.0;

        div()
            .rounded(theme::radius_lg())
            .bg(ui::bg_surface(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .p_3()
            .flex()
            .flex_col()
            .gap_2()
            .max_h(px(400.0))
            .overflow_y_scrollbar()
            // Header
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .text_size(px(14.0))
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .child("性能分析"),
                    )
                    .child(div().flex_1())
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(format!("共 {} 条请求", total_requests)),
                    ),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            // Key metrics row
            .child(
                div()
                    .flex()
                    .gap_2()
                    .child(perf_metric_card(
                        "总请求数",
                        &format!("{total_requests}"),
                        PluginAccent::Blue,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "总流量",
                        &crate::model::format_bytes(stats.total_bytes),
                        PluginAccent::Cyan,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "平均响应",
                        &format!("{:.0}ms", stats.avg_response_time_ms),
                        PluginAccent::Green,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "错误率",
                        &format!("{:.1}%", error_rate_pct),
                        if error_rate_pct > 10.0 {
                            PluginAccent::Rose
                        } else {
                            PluginAccent::Amber
                        },
                        cx,
                    )),
            )
            // Response time row
            .child(
                div()
                    .flex()
                    .gap_2()
                    .child(perf_metric_card(
                        "最大响应",
                        &format!("{}ms", stats.max_response_time_ms),
                        PluginAccent::Rose,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "最小响应",
                        &format!("{}ms", stats.min_response_time_ms),
                        PluginAccent::Green,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "请求/秒",
                        &format!("{:.1}", stats.requests_per_second),
                        PluginAccent::Purple,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "",
                        "",
                        PluginAccent::Blue,
                        cx,
                    )),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            // Status distribution
            .child(section_label("状态码分布", cx))
            .child(
                div()
                    .flex()
                    .gap_2()
                    .child(perf_metric_card(
                        "2xx 成功",
                        &format!("{}", stats.status_code_distribution.ok_2xx),
                        PluginAccent::Green,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "3xx 重定向",
                        &format!("{}", stats.status_code_distribution.redirect_3xx),
                        PluginAccent::Blue,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "4xx 客户端错误",
                        &format!("{}", stats.status_code_distribution.client_error_4xx),
                        PluginAccent::Amber,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "5xx 服务端错误",
                        &format!("{}", stats.status_code_distribution.server_error_5xx),
                        PluginAccent::Rose,
                        cx,
                    )),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            // Content type distribution
            .child(section_label("内容类型分布", cx))
            .child(
                div()
                    .flex()
                    .gap_2()
                    .child(perf_metric_card(
                        "HTML",
                        &format!("{}", stats.content_type_distribution.html),
                        PluginAccent::Blue,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "JSON",
                        &format!("{}", stats.content_type_distribution.json),
                        PluginAccent::Green,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "图片",
                        &format!("{}", stats.content_type_distribution.image),
                        PluginAccent::Purple,
                        cx,
                    ))
                    .child(perf_metric_card(
                        "其他",
                        &format!(
                            "{}",
                            stats.content_type_distribution.css
                                + stats.content_type_distribution.javascript
                                + stats.content_type_distribution.other
                        ),
                        PluginAccent::Slate,
                        cx,
                    )),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            // Slowest endpoints
            .child(section_label("最慢的 Top 10 端点", cx))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_px()
                    .children(
                        stats
                            .slowest_endpoints
                            .iter()
                            .take(10)
                            .map(|ep| {
                                let method_color = theme::http_method_color(&ep.method, tokens(cx).is_dark());
                                div()
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .p_1()
                                    .rounded(theme::radius_sm())
                                    .hover(|s| s.bg(ui::bg_subtle(cx)))
                                    .child(
                                        div()
                                            .w(px(54.0))
                                            .text_size(px(11.0))
                                            .font_weight(gpui::FontWeight::SEMIBOLD)
                                            .text_color(method_color)
                                            .child(ep.method.clone()),
                                    )
                                    .child(
                                        div()
                                            .flex_1()
                                            .text_size(px(11.0))
                                            .font_family(ui::font_mono())
                                            .text_color(ui::text_primary(cx))
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(ep.url.clone()),
                                    )
                                    .child(
                                        div()
                                            .w(px(60.0))
                                            .text_align(gpui::TextAlign::Right)
                                            .text_size(px(11.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(format!("{:.0}ms", ep.avg_duration_ms)),
                                    )
                                    .child(
                                        div()
                                            .w(px(40.0))
                                            .text_align(gpui::TextAlign::Right)
                                            .text_size(px(10.0))
                                            .text_color(ui::text_tertiary(cx))
                                            .child(format!("×{}", ep.count)),
                                    )
                            }),
                    ),
            )
            .into_any_element()
    }

    pub(super) fn ensure_breakpoint_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.breakpoint_url_input.is_none() {
            self.breakpoint_url_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("*")));
        }
        if self.breakpoint_method_input.is_none() {
            self.breakpoint_method_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("ALL")));
        }
    }

    pub(super) fn ensure_rewrite_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.rewrite_name_input.is_none() {
            self.rewrite_name_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("规则名称")));
        }
        if self.rewrite_url_input.is_none() {
            self.rewrite_url_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("*")));
        }
    }

    pub(super) fn render_breakpoint_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let rules = self.breakpoint_rules.clone();
        div()
            .rounded(theme::radius_lg())
            .bg(ui::bg_surface(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .p_3()
            .flex()
            .flex_col()
            .gap_2()
            .max_h(px(400.0))
            .overflow_y_scrollbar()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .text_size(px(14.0))
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .child("断点规则"),
                    )
                    .child(div().flex_1())
                    .child(
                        Button::new("add-breakpoint-rule-btn")
                            .label("添加规则")
                            .with_size(Size::XSmall)
                            .with_variant(ButtonVariant::Primary)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.add_breakpoint_rule(cx);
                            })),
                    ),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .children(rules.iter().map(|rule| {
                        let url_pattern = rule.url_pattern.clone();
                        let method = rule.method.clone();
                        let phase = rule.phase;
                        let enabled = rule.enabled;
                        let id_enabled = rule.id.clone();
                        let id_delete = rule.id.clone();
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .p_2()
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_subtle(cx))
                            .child(
                                div()
                                    .id(SharedString::from(format!("bp-enabled-{}", rule.id)))
                                    .w(px(20.0))
                                    .h(px(20.0))
                                    .rounded(theme::radius_sm())
                                    .bg(if enabled { ui::success(cx) } else { ui::bg_subtle(cx) })
                                    .border_1()
                                    .border_color(if enabled { ui::success(cx) } else { ui::border_light(cx) })
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(10.0))
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.toggle_breakpoint_rule_enabled(id_enabled.clone(), cx);
                                    }))
                                    .child(if enabled { "✓" } else { "" }),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .h(px(24.0))
                                    .rounded(theme::radius_sm())
                                    .bg(ui::bg_canvas(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .px_2()
                                    .flex()
                                    .items_center()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_primary(cx))
                                    .child(url_pattern),
                            )
                            .child(
                                div()
                                    .w(px(70.0))
                                    .h(px(24.0))
                                    .rounded(theme::radius_sm())
                                    .bg(ui::bg_canvas(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .px_1()
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(10.0))
                                    .text_color(if method.is_empty() || method == "ALL" {
                                        ui::text_secondary(cx)
                                    } else {
                                        ui::text_primary(cx)
                                    })
                                    .child(if method.is_empty() { "ALL".to_string() } else { method.clone() }),
                            )
                            .child(
                                div()
                                    .w(px(60.0))
                                    .h(px(24.0))
                                    .rounded(theme::radius_sm())
                                    .bg(ui::bg_canvas(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .px_1()
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(10.0))
                                    .text_color(ui::text_primary(cx))
                                    .child(phase.label()),
                            )
                            .child(
                                div()
                                    .id(SharedString::from(format!("bp-del-{}", rule.id)))
                                    .w(px(20.0))
                                    .h(px(20.0))
                                    .rounded(theme::radius_sm())
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(12.0))
                                    .text_color(ui::danger(cx))
                                    .cursor_pointer()
                                    .hover(|s| s.bg(theme::rgba_with_alpha(ui::danger(cx).into(), 0.1)))
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.remove_breakpoint_rule(id_delete.clone(), cx);
                                    }))
                                    .child("✕"),
                            )
                    })),
            )
            .into_any_element()
    }

    pub(super) fn render_throttle_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let current_config = self.engine.throttle_manager().config();
        let presets = [
            ThrottlePreset::Off,
            ThrottlePreset::ThreeG,
            ThrottlePreset::FourG,
            ThrottlePreset::Custom,
        ];
        let custom_kbps = current_config.custom_kbps;
        div()
            .rounded(theme::radius_lg())
            .bg(ui::bg_surface(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .p_3()
            .flex()
            .flex_col()
            .gap_2()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .text_size(px(14.0))
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .child("限速控制"),
                    )
                    .child(div().flex_1())
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(format!("当前: {}", current_config.preset.label())),
                    ),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            .child(
                div()
                    .flex()
                    .gap_2()
                    .children(presets.iter().map(|&preset| {
                        let is_active = current_config.preset == preset;
                        let color = if is_active { ui::success(cx) } else { ui::text_secondary(cx) };
                        div()
                            .id(SharedString::from(format!("throttle-preset-{:?}", preset)))
                            .px_3()
                            .h(px(28.0))
                            .rounded(theme::radius_sm())
                            .bg(if is_active {
                                theme::rgba_with_alpha(color.into(), 0.12)
                            } else {
                                ui::bg_subtle(cx)
                            })
                            .border_1()
                            .border_color(if is_active { color } else { ui::border_light(cx) })
                            .flex()
                            .items_center()
                            .justify_center()
                            .text_size(px(11.0))
                            .text_color(if is_active { color } else { ui::text_secondary(cx) })
                            .font_weight(if is_active { gpui::FontWeight::SEMIBOLD } else { gpui::FontWeight::NORMAL })
                            .cursor_pointer()
                            .on_click(cx.listener(move |panel, _, _, cx| {
                                panel.set_throttle_preset(preset, cx);
                            }))
                            .child(preset.label())
                    })),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child("自定义 Kbps:"),
                    )
                    .child(
                        div()
                            .w(px(80.0))
                            .h(px(24.0))
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_canvas(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .px_2()
                            .flex()
                            .items_center()
                            .text_size(px(11.0))
                            .text_color(ui::text_primary(cx))
                            .child(format!("{custom_kbps}")),
                    )
                    .child(
                        Button::new("throttle-custom-apply-btn")
                            .label("应用")
                            .with_size(Size::XSmall)
                            .with_variant(ButtonVariant::Secondary)
                            .on_click(cx.listener(move |panel, _, _, cx| {
                                panel.set_custom_kbps_value(custom_kbps, cx);
                            })),
                    ),
            )
            .into_any_element()
    }

    pub(super) fn render_rewrite_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let rules = self.rewrite_rules.clone();
        div()
            .rounded(theme::radius_lg())
            .bg(ui::bg_surface(cx))
            .border_1()
            .border_color(ui::border_light(cx))
            .p_3()
            .flex()
            .flex_col()
            .gap_2()
            .max_h(px(400.0))
            .overflow_y_scrollbar()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .text_size(px(14.0))
                            .font_weight(gpui::FontWeight::SEMIBOLD)
                            .child("改写规则"),
                    )
                    .child(div().flex_1())
                    .child(
                        Button::new("add-rewrite-rule-btn")
                            .label("添加规则")
                            .with_size(Size::XSmall)
                            .with_variant(ButtonVariant::Primary)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.add_rewrite_rule(cx);
                            })),
                    ),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .children(rules.iter().map(|rule| {
                        let id = rule.id.clone();
                        let name = rule.name.clone();
                        let url_pattern = rule.condition.url_pattern.clone();
                        let action_target = rule.actions.first().map(|a| a.target).unwrap_or(RewriteTarget::ResponseHeader);
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .p_2()
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_subtle(cx))
                            .child(
                                div()
                                    .w(px(20.0))
                                    .h(px(20.0))
                                    .rounded(theme::radius_sm())
                                    .bg(if rule.enabled { ui::success(cx) } else { ui::bg_subtle(cx) })
                                    .border_1()
                                    .border_color(if rule.enabled { ui::success(cx) } else { ui::border_light(cx) })
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(10.0))
                                    .child(if rule.enabled { "✓" } else { "" }),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_primary(cx))
                                    .overflow_hidden()
                                    .text_ellipsis()
                                    .child(name),
                            )
                            .child(
                                div()
                                    .w(px(60.0))
                                    .text_size(px(10.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child(url_pattern),
                            )
                            .child(
                                div()
                                    .w(px(70.0))
                                    .text_size(px(10.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child(action_target.label()),
                            )
                            .child(
                                div()
                                    .id(SharedString::from(format!("rw-del-{}", rule.id)))
                                    .w(px(20.0))
                                    .h(px(20.0))
                                    .rounded(theme::radius_sm())
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(12.0))
                                    .text_color(ui::danger(cx))
                                    .cursor_pointer()
                                    .hover(|s| s.bg(theme::rgba_with_alpha(ui::danger(cx).into(), 0.1)))
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.remove_rewrite_rule(id.clone(), cx);
                                    }))
                                    .child("✕"),
                            )
                    })),
            )
            .into_any_element()
    }

    pub(super) fn status_text(&self) -> String {
        if let Some(ref notice) = self.notice {
            return notice.clone();
        }
        if self.loading {
            return String::from("正在加载抓包记录...");
        }
        if self.exchanges.is_empty() {
            return String::from("捕获引擎未接入 — 当前仅展示已持久化的抓包数据");
        }
        let start = self.offset + 1;
        let visible_end = self.offset + self.exchanges.len() as i64;
        if self.filter.hide_static {
            format!(
                "第 {start}–{visible_end} 条（静态文件已隐藏），总计约 {} 条",
                self.total
            )
        } else {
            let end = (self.offset + PAGE_SIZE).min(self.total);
            format!("第 {start}–{end} 条，共 {} 条", self.total)
        }
    }

    pub(super) fn status_color(status: i64, cx: &App) -> gpui::Rgba {
        if status >= 500 {
            tokens(cx).danger.into()
        } else if status >= 400 {
            tokens(cx).warning.into()
        } else if status >= 300 {
            tokens(cx).info.into()
        } else if status >= 200 {
            tokens(cx).success.into()
        } else {
            tokens(cx).muted_foreground.into()
        }
    }
}
