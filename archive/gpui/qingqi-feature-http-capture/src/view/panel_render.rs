//! 各功能面板的元素渲染。

use gpui::{
    App, AppContext, Context, InteractiveElement, IntoElement, ParentElement, Styled, Window, div,
    px,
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

        // 底部统计（设计稿 24）：「N 个域名 · N 条请求」/「按域名聚合」。
        let domain_count = rows.iter().filter(|row| row.is_domain).count();
        let request_count = rows.len() - domain_count;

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
                            let host = row.display.clone();
                            let count = row.request_count;
                            // 折叠组：右侧「已折叠 · 点击展开」（设计稿 24）。
                            let collapsed_hint = (!is_expanded)
                                .then(|| {
                                    div()
                                        .text_size(px(11.0))
                                        .text_color(ui::text_tertiary(cx))
                                        .child("已折叠 · 点击展开")
                                })
                                .into_iter();
                            Some(
                                div()
                                    .id(SharedString::from(format!("tree-domain-{}", &node_id)))
                                    .h(px(32.0))
                                    .px_3()
                                    .pl(px(8.0))
                                    .bg(ui::bg_subtle(cx))
                                    .hover(|s| s.bg(ui::bg_hover(cx)).cursor_pointer())
                                    .flex()
                                    .items_center()
                                    .gap(px(6.0))
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.toggle_tree_node(node_id.clone(), cx);
                                    }))
                                    .child(
                                        div()
                                            .w(px(12.0))
                                            .text_size(px(9.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(if is_expanded { "v" } else { ">" }),
                                    )
                                    .child(
                                        div()
                                            .font_family(font_mono())
                                            .text_size(px(12.0))
                                            .font_weight(gpui::FontWeight::MEDIUM)
                                            .text_color(ui::text_primary(cx))
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(host),
                                    )
                                    .child(
                                        div()
                                            .font_family(font_mono())
                                            .text_size(px(11.0))
                                            .text_color(ui::text_tertiary(cx))
                                            .child(count.to_string()),
                                    )
                                    .child(div().flex_1())
                                    .children(collapsed_hint),
                            )
                        } else {
                            let domain_idx = rows
                                .iter()
                                .position(|r| r.node_id == row.node_id && !r.is_domain);
                            let domain = domain_idx
                                .and_then(|idx| rows[..idx].iter().rev().find(|r| r.is_domain))?;
                            let domain_id = &domain.node_id;
                            if !expanded.contains(domain_id) {
                                return None;
                            }
                            let ex_id = row.exchange_id?;
                            let is_selected = selected_id == Some(ex_id);
                            // 设计稿 24：方法 · 路径 · 状态码 · 耗时 列对齐；
                            // GET 等安全方法用墨灰，写方法走语义色。
                            let method = row.method.clone();
                            let method_color = match method.as_str() {
                                "GET" | "HEAD" | "OPTIONS" => ui::text_secondary(cx).into(),
                                _ => theme::http_method_color(&method, dark),
                            };
                            let path = row.path.clone();
                            let status = row.status;
                            let status_color = match status {
                                200..=299 => ui::success(cx),
                                300..=399 => tokens(cx).accent,
                                400..=599 => ui::danger(cx),
                                _ => ui::text_tertiary(cx),
                            };
                            let duration = format!("{} ms", row.duration_ms as u64);
                            Some(
                                div()
                                    .id(("tree-req", ex_id as u64))
                                    .h(px(28.0))
                                    .px_3()
                                    .pl(px(28.0))
                                    .bg(if is_selected {
                                        tokens(cx).accent_tint
                                    } else {
                                        ui::bg_surface(cx)
                                    })
                                    .hover(|s| s.bg(ui::bg_hover(cx)).cursor_pointer())
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .font_family(font_mono())
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel.select_exchange(ex_id, cx);
                                    }))
                                    .child(
                                        div()
                                            .w(px(44.0))
                                            .flex_none()
                                            .text_size(px(11.0))
                                            .text_color(method_color)
                                            .child(method),
                                    )
                                    .child(
                                        div()
                                            .flex_1()
                                            .min_w(px(0.0))
                                            .text_size(px(11.0))
                                            .text_color(ui::text_primary(cx))
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(path),
                                    )
                                    .child(
                                        div()
                                            .w(px(36.0))
                                            .flex_none()
                                            .text_right()
                                            .text_size(px(11.0))
                                            .text_color(status_color)
                                            .child(status.to_string()),
                                    )
                                    .child(
                                        div()
                                            .w(px(64.0))
                                            .flex_none()
                                            .text_right()
                                            .text_size(px(11.0))
                                            .text_color(ui::text_tertiary(cx))
                                            .child(duration),
                                    ),
                            )
                        }
                    })),
            )
            // 底部统计行（设计稿 24）
            .child(
                div()
                    .h(px(28.0))
                    .flex_none()
                    .px_3()
                    .border_t_1()
                    .border_color(ui::border_light(cx))
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(format!("{domain_count} 个域名 · {request_count} 条请求")),
                    )
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_tertiary(cx))
                            .child("按域名聚合"),
                    ),
            )
            .into_any_element()
    }

    /// 性能分析面板。作为 Popover 的内容渲染：外壳由 Popover 提供，
    /// 这里只给指标网格 + 滚动。
    pub(super) fn render_performance_panel(&self, cx: &App) -> gpui::AnyElement {
        let stats = match &self.performance_stats {
            Some(s) => s.clone(),
            None => {
                return div()
                    .p_2()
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
            .flex()
            .flex_col()
            .gap_2()
            .max_h(px(520.0))
            .overflow_y_scrollbar()
            .child(popover_section(
                format!("性能分析 · 共 {total_requests} 条请求"),
                cx,
            ))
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
            .child(div().flex().flex_col().gap_px().children(
                stats.slowest_endpoints.iter().take(10).map(|ep| {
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
            ))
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

    /// 断点规则面板。Sheet 提供标题与滚动，这里只给操作行 + 规则列表。
    pub(super) fn render_breakpoint_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let rules = self.breakpoint_rules.clone();
        div()
            .flex()
            .flex_col()
            .gap_2()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(div().flex_1())
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(format!("共 {} 条规则", rules.len())),
                    )
                    .child(
                        Button::new("add-breakpoint-rule-btn")
                            .label("添加规则")
                            .with_size(Size::XSmall)
                            .with_variant(ButtonVariant::Primary)
                            .on_click(cx.listener(|panel, _, window, cx| {
                                panel.add_breakpoint_rule(window, cx);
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
                                    .bg(if enabled {
                                        ui::success(cx)
                                    } else {
                                        ui::bg_subtle(cx)
                                    })
                                    .border_1()
                                    .border_color(if enabled {
                                        ui::success(cx)
                                    } else {
                                        ui::border_light(cx)
                                    })
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(10.0))
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |panel, _, _, cx| {
                                        panel
                                            .toggle_breakpoint_rule_enabled(id_enabled.clone(), cx);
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
                                    .child(if method.is_empty() {
                                        "ALL".to_string()
                                    } else {
                                        method.clone()
                                    }),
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
                                    .hover(|s| {
                                        s.bg(theme::rgba_with_alpha(ui::danger(cx).into(), 0.1))
                                    })
                                    .on_click(cx.listener(move |panel, _, window, cx| {
                                        panel.remove_breakpoint_rule(id_delete.clone(), window, cx);
                                    }))
                                    .child("✕"),
                            )
                    })),
            )
            .into_any_element()
    }

    /// 限速控制面板。Sheet 提供标题，这里给预设分段 + 自定义数值输入。
    ///
    /// 原实现的“自定义 Kbps”是只读文本 + 一个把同一个值写回的“应用”按钮
    /// （点击无效）；现在换成 `NumberInput`，应用时读取输入值写入引擎。
    pub(super) fn render_throttle_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let current_config = self.engine.throttle_manager().config();
        let presets = [
            ThrottlePreset::Off,
            ThrottlePreset::ThreeG,
            ThrottlePreset::FourG,
            ThrottlePreset::Custom,
        ];
        let preset_ids = ["off", "3g", "4g", "custom"];
        let selected = presets
            .iter()
            .position(|preset| *preset == current_config.preset)
            .unwrap_or(0);

        let handle = cx.entity();
        let items: Vec<SegItem> = presets
            .iter()
            .zip(preset_ids.iter())
            .map(|(preset, id)| SegItem::new(*id, preset.label()))
            .collect();
        let presets_for_change = presets;

        let custom_input = self.throttle_custom_input.clone();
        let apply_input = self.throttle_custom_input.clone();
        let apply_handle = handle.clone();
        let apply_handle2 = handle.clone();

        div()
            .flex()
            .flex_col()
            .gap_3()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(section_label("预设", cx))
                    .child(
                        Segmented::new("throttle-preset-seg")
                            .items(items)
                            .selected(selected)
                            .on_change(move |index, _window, cx| {
                                if let Some(&preset) = presets_for_change.get(index) {
                                    apply_handle2.update(cx, |view, cx| {
                                        view.set_throttle_preset(preset, cx)
                                    });
                                }
                            }),
                    ),
            )
            .child(Divider::horizontal().color(ui::border_light(cx)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(section_label("自定义 Kbps", cx))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .child(match custom_input {
                                Some(input) => NumberInput::new(&input)
                                    .min(0.0)
                                    .step(64.0)
                                    .suffix("Kbps")
                                    .w(px(140.0))
                                    .into_any_element(),
                                None => div()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_tertiary(cx))
                                    .child("加载中…")
                                    .into_any_element(),
                            })
                            .child(
                                Button::new("throttle-custom-apply-btn")
                                    .label("应用")
                                    .with_size(Size::XSmall)
                                    .with_variant(ButtonVariant::Secondary)
                                    .on_click(move |_, window, cx| {
                                        let Some(input) = apply_input.clone() else {
                                            return;
                                        };
                                        let text = input.read(cx).value().to_string();
                                        match text.trim().parse::<u32>() {
                                            Ok(kbps) => apply_handle.update(cx, |view, cx| {
                                                view.set_custom_kbps_value(kbps, window, cx);
                                            }),
                                            Err(_) => push_notification(
                                                window,
                                                cx,
                                                Toast::warning("请输入有效的 Kbps 数值"),
                                            ),
                                        }
                                    }),
                            ),
                    ),
            )
            .into_any_element()
    }

    /// 改写规则面板。Sheet 提供标题与滚动。
    ///
    /// 原实现的启用开关只有样式、没有 `on_click`（点了没反应），
    /// 换成 `Switch` 并接上处理函数。
    pub(super) fn render_rewrite_panel(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let rules = self.rewrite_rules.clone();
        let handle = cx.entity();
        div()
            .flex()
            .flex_col()
            .gap_2()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(div().flex_1())
                    .child(
                        div()
                            .text_size(px(11.0))
                            .text_color(ui::text_secondary(cx))
                            .child(format!("共 {} 条规则", rules.len())),
                    )
                    .child(
                        Button::new("add-rewrite-rule-btn")
                            .label("添加规则")
                            .with_size(Size::XSmall)
                            .with_variant(ButtonVariant::Primary)
                            .on_click(cx.listener(|panel, _, window, cx| {
                                panel.add_rewrite_rule(window, cx);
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
                        let enabled = rule.enabled;
                        let action_target = rule
                            .actions
                            .first()
                            .map(|a| a.target)
                            .unwrap_or(RewriteTarget::ResponseHeader);
                        let switch_id = rule.id.clone();
                        let switch_handle = handle.clone();
                        let del_id = rule.id.clone();
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .p_2()
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_subtle(cx))
                            .child(
                                Switch::new(SharedString::from(format!("rw-enabled-{switch_id}")))
                                    .checked(enabled)
                                    .on_click(move |_checked, _window, cx| {
                                        switch_handle.update(cx, |view, cx| {
                                            view.toggle_rewrite_rule_enabled(switch_id.clone(), cx);
                                        });
                                    }),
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
                                    .id(SharedString::from(format!("rw-del-{id}")))
                                    .w(px(20.0))
                                    .h(px(20.0))
                                    .rounded(theme::radius_sm())
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_size(px(12.0))
                                    .text_color(ui::danger(cx))
                                    .cursor_pointer()
                                    .hover(|s| {
                                        s.bg(theme::rgba_with_alpha(ui::danger(cx).into(), 0.1))
                                    })
                                    .on_click(cx.listener(move |panel, _, window, cx| {
                                        panel.remove_rewrite_rule(del_id.clone(), window, cx);
                                    }))
                                    .child("✕"),
                            )
                    })),
            )
            .into_any_element()
    }

    /// 请求构造器面板。Sheet 提供标题，这里给方法/URL/请求头/请求体/响应。
    pub(super) fn render_composer_body(&self, cx: &mut Context<Self>) -> gpui::AnyElement {
        let dark = tokens(cx).is_dark();
        let composer_method = self.composer_method.clone();
        let composer_url = self.composer_url.clone().expect("composer url initialized");
        let composer_headers = self
            .composer_headers
            .clone()
            .expect("composer headers initialized");
        let composer_body_input = self
            .composer_body
            .clone()
            .expect("composer body initialized");
        let composer_response = self.composer_response.clone();
        let composer_sending = self.composer_sending;
        let method_options = ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"];

        div()
            .flex()
            .flex_col()
            .gap_2()
            // Method + URL + Send row
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap_2()
                    .child(
                        div().flex().gap_1().child(section_label("方法", cx)).child(
                            div()
                                .flex()
                                .gap_px()
                                .child(
                                    div()
                                        .w(px(72.0))
                                        .h(px(28.0))
                                        .rounded(theme::radius_sm())
                                        .bg(ui::bg_subtle(cx))
                                        .border_1()
                                        .border_color(ui::border_light(cx))
                                        .px_1()
                                        .flex()
                                        .items_center()
                                        .text_size(px(11.0))
                                        .font_weight(gpui::FontWeight::SEMIBOLD)
                                        .text_color(theme::http_method_color(
                                            &composer_method,
                                            dark,
                                        ))
                                        .child(composer_method.clone()),
                                )
                                .children(method_options.iter().map(|&m| {
                                    let active = composer_method == m;
                                    let method_color = theme::http_method_color(m, dark);
                                    div()
                                        .id(SharedString::from(format!("composer-method-{m}")))
                                        .px_1p5()
                                        .h(px(20.0))
                                        .rounded(theme::radius_sm())
                                        .bg(if active {
                                            theme::rgba_with_alpha(method_color, 0.18)
                                        } else {
                                            ui::bg_subtle(cx)
                                        })
                                        .border_1()
                                        .border_color(if active {
                                            method_color
                                        } else {
                                            ui::border_light(cx).into()
                                        })
                                        .flex()
                                        .items_center()
                                        .text_size(px(10.0))
                                        .text_color(if active {
                                            method_color
                                        } else {
                                            ui::text_secondary(cx).into()
                                        })
                                        .cursor_pointer()
                                        .on_click(cx.listener(move |panel, _, _, cx| {
                                            panel.set_composer_method(m.to_string(), cx);
                                        }))
                                        .child(m)
                                })),
                        ),
                    )
                    .child(
                        div().flex_1().child(
                            Input::new(&composer_url)
                                .shell()
                                .text_size(px(11.0))
                                .font_family(ui::font_mono()),
                        ),
                    )
                    .child(
                        Button::new("composer-send-btn")
                            .label(if composer_sending {
                                "发送中..."
                            } else {
                                "发送"
                            })
                            .with_size(Size::Small)
                            .with_variant(ButtonVariant::Primary)
                            .disabled(composer_sending)
                            .on_click(cx.listener(|panel, _, window, cx| {
                                panel.send_composer_request(window, cx);
                            })),
                    ),
            )
            // Headers
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(section_label("请求头 (每行一个，格式: Key: Value)", cx))
                    .child(
                        div()
                            .h(px(80.0))
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_subtle(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .p_1()
                            .child(
                                Input::new(&composer_headers)
                                    .appearance(false)
                                    .bordered(false)
                                    .focus_bordered(false)
                                    .w(px(260.0))
                                    .h(px(78.0))
                                    .text_size(px(11.0))
                                    .font_family(ui::font_mono()),
                            ),
                    ),
            )
            // Body
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(section_label("请求体", cx))
                    .child(
                        div()
                            .h(px(100.0))
                            .rounded(theme::radius_sm())
                            .bg(ui::bg_subtle(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .p_1()
                            .child(
                                Input::new(&composer_body_input)
                                    .appearance(false)
                                    .bordered(false)
                                    .focus_bordered(false)
                                    .w(px(260.0))
                                    .h(px(98.0))
                                    .text_size(px(11.0))
                                    .font_family(ui::font_mono()),
                            ),
                    ),
            )
            // Response
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .child(section_label("响应", cx))
                    .child(render_composer_response(composer_response, cx)),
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
