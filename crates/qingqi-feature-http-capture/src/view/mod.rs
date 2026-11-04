use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use crate::{
    breakpoint::{BreakpointPhase, BreakpointRule},
    certificate::CaManager,
    composer::{ComposedResponse, ComposedRequest},
    engine::CaptureEngine,
    manifest,
    mock_store::MockStore,
    model::{
        BodyDisplay, CaptureEndpoint, CaptureSetupInfo, CapturedExchange, CertificateStatus,
        DetailTab, FilterState,
    },
    performance,
    rewrite::{RewriteRule, RewriteTarget},
    session_tree::{self, FlatRow},
    store::CaptureStore,
    throttle::ThrottlePreset,
    video_sniff,
};
use gpui::{
    ClipboardItem, Context, Entity, InteractiveElement, IntoElement,
    ParentElement, Render, SharedString, StatefulInteractiveElement, Styled, Subscription, Task,
    Window, div, px,
};
use qingqi_ui::components::button::{Button, ButtonVariant, ButtonVariants};
use qingqi_ui::components::styled::Disableable;
use qingqi_ui::components::styled::Sizable;
use qingqi_ui::components::styled::Size;

use qingqi_plugin::{
    events::{AppEventBus, AppEventKind},
    plugin_spec::PluginAccent,
};
use qingqi_ui::components::divider::Divider;
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::components::scroll::ScrollbarExt;
use qingqi_ui::components::theme::Theme;
use qingqi_ui::token::tokens;
use qingqi_ui::{
    theme,
    ui::{self, components, font_mono},
};

const PAGE_SIZE: i64 = 50;
const DEFAULT_PROXY_PORT: u16 = 8899;

pub struct CaptureView {
    store: Arc<Mutex<CaptureStore>>,
    engine: Arc<CaptureEngine>,
    ca_manager: Arc<Mutex<CaManager>>,
    search_input: Option<Entity<InputState>>,
    host_input: Option<Entity<InputState>>,
    filter: FilterState,
    exchanges: Vec<CapturedExchange>,
    total: i64,
    selected_id: Option<i64>,
    selected_detail: Option<CapturedExchange>,
    detail_tab: DetailTab,
    offset: i64,
    engine_running: bool,
    engine_port: u16,
    setup_info: CaptureSetupInfo,
    notice: Option<String>,
    loading: bool,
    load_generation: u64,
    reload_task: Option<Task<()>>,
    detail_task: Option<Task<()>>,
    event_task: Option<Task<()>>,
    subscriptions: Vec<Subscription>,
    // Composer state
    composer_visible: bool,
    composer_method: String,
    composer_url: Option<Entity<InputState>>,
    composer_headers: Option<Entity<InputState>>,
    composer_body: Option<Entity<InputState>>,
    composer_response: Option<ComposedResponse>,
    composer_sending: bool,
    // Tree view state
    tree_view_mode: bool,
    tree_rows: Vec<FlatRow>,
    tree_expanded: std::collections::HashSet<String>,
    tree_load_generation: u64,
    tree_task: Option<Task<()>>,
    // Performance panel state
    performance_visible: bool,
    performance_stats: Option<performance::PerformanceStats>,
    performance_task: Option<Task<()>>,
    performance_load_generation: u64,
    // Breakpoint panel state
    breakpoint_visible: bool,
    breakpoint_rules: Vec<BreakpointRule>,
    breakpoint_url_input: Option<Entity<InputState>>,
    breakpoint_method_input: Option<Entity<InputState>>,
    // Throttle panel state
    throttle_visible: bool,
    #[allow(dead_code)]
    throttle_custom_input: Option<Entity<InputState>>,
    // Rewrite panel state
    rewrite_visible: bool,
    rewrite_rules: Vec<RewriteRule>,
    rewrite_name_input: Option<Entity<InputState>>,
    rewrite_url_input: Option<Entity<InputState>>,
}

impl Render for CaptureView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.ensure_inputs(window, cx);
        self.ensure_composer_inputs(window, cx);
        self.ensure_breakpoint_inputs(window, cx);
        self.ensure_rewrite_inputs(window, cx);
        let dark = tokens(cx).is_dark();
        let exchanges = self.exchanges.clone();
        let total = self.total;
        let selected_id = self.selected_id;
        let selected_detail = self.selected_detail.clone();
        let offset = self.offset;
        let engine_running = self.engine_running;
        let search_input = self.search_input.clone().expect("search input initialized");
        let host_input = self.host_input.clone().expect("host input initialized");
        let composer_visible = self.composer_visible;
        let composer_method = self.composer_method.clone();
        let composer_url = self.composer_url.clone().expect("composer url initialized");
        let composer_headers = self.composer_headers.clone().expect("composer headers initialized");
        let composer_body = self.composer_body.clone().expect("composer body initialized");
        let composer_response = self.composer_response.clone();
        let composer_sending = self.composer_sending;
        let filter_method = self.filter.method.clone();
        let filter_error_only = self.filter.error_only;
        let filter_https_only = self.filter.https_only;
        let filter_hide_static = self.filter.hide_static;
        let detail_tab = self.detail_tab;
        let notice = self.notice.clone();
        let setup_info = self.setup_info.clone();
        let certificate_status = setup_info.certificate_status;
        let local_proxy = setup_info.local_endpoint.http_proxy_url();
        let lan_proxy = setup_info.lan_endpoint.http_proxy_url();
        let mobile_cert_path = setup_info.mobile_cert_path.clone();
        let cert_download_url = setup_info.cert_download_url.clone();
        let has_active_filter = !self.filter.search.trim().is_empty()
            || !self.filter.host.trim().is_empty()
            || !self.filter.method.is_empty()
            || self.filter.error_only
            || self.filter.https_only
            || self.filter.hide_static;
        let page_count = exchanges.len();
        let has_prev = offset > 0;
        // When hide_static is on, the SQL count includes static files that are
        // filtered in-memory, so we use the actual page result count to decide
        // whether a next page might exist.
        let has_next = if filter_hide_static {
            page_count == PAGE_SIZE as usize
        } else {
            offset + PAGE_SIZE < total
        };

        div()
            .size_full()
            .bg(ui::bg_canvas(cx))
            .text_color(ui::text_primary(cx))
            .font_family(ui::font_ui())
            .flex()
            .flex_col()
            .gap_3()
            .p_4()
            // ── Header ──
            .child(
                div()
                    .h(px(54.0))
                    .rounded(theme::radius_lg())
                    .bg(ui::bg_surface(cx))
                    .border_1()
                    .border_color(ui::border_light(cx))
                    .px_4()
                    .flex()
                    .items_center()
                    .gap_3()
                    .child(
                        div()
                            .w(px(34.0))
                            .h(px(34.0))
                            .rounded(theme::radius_md())
                            .bg(if engine_running {
                                ui::success(cx)
                            } else {
                                ui::bg_subtle(cx)
                            })
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(ui::icon_element(
                                "icons/antenna.svg",
                                if engine_running {
                                    ui::bg_canvas(cx).into()
                                } else {
                                    ui::text_secondary(cx).into()
                                },
                                18.0,
                            )),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_0p5()
                            .child(
                                div()
                                    .text_size(px(18.0))
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .child("抓包代理"),
                            )
                            .child(
                                div()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child(if engine_running {
                                        "HTTP/HTTPS MITM 代理运行中，可接入桌面或移动端"
                                    } else {
                                        "启动代理后，将系统或手机代理指向下方地址"
                                    }),
                            ),
                    )
                    .child(div().flex_1())
                    .child(status_badge(
                        if engine_running {
                            "运行中"
                        } else {
                            "已停止"
                        },
                        if engine_running {
                            ui::success(cx).into()
                        } else {
                            ui::text_secondary(cx).into()
                        },
                    ))
                    .child(status_badge(
                        certificate_status.label(),
                        if certificate_status == CertificateStatus::Installed {
                            ui::success(cx).into()
                        } else if certificate_status.ready_for_https() {
                            ui::warning(cx).into()
                        } else {
                            ui::danger(cx).into()
                        },
                    ))
                    .child(if engine_running {
                        Button::new("stop-proxy-btn").label("停止代理").with_size(Size::Small).with_variant(ButtonVariant::Danger)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.stop_proxy(cx);
                            }))
                    } else {
                        Button::new("start-proxy-btn").label("启动代理").with_size(Size::Small).with_variant(ButtonVariant::Primary)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.start_proxy(cx);
                            }))
                    })
                    .child({
                        Button::new("export-har-btn").label("导出 HAR").with_size(Size::Small).with_variant(ButtonVariant::Secondary)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.export_har(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-composer-btn").label("请求构造器").with_size(Size::Small).with_variant(if self.composer_visible {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_composer(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-tree-view-btn").label(if self.tree_view_mode { "列表视图" } else { "树形视图" }).with_size(Size::Small).with_variant(if self.tree_view_mode {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_tree_view(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-performance-btn").label("性能分析").with_size(Size::Small).with_variant(if self.performance_visible {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_performance(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-breakpoint-btn").label("断点规则").with_size(Size::Small).with_variant(if self.breakpoint_visible {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_breakpoint_panel(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-throttle-btn").label("限速控制").with_size(Size::Small).with_variant(if self.throttle_visible {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_throttle_panel(cx);
                            }))
                    })
                    .child({
                        Button::new("toggle-rewrite-btn").label("改写规则").with_size(Size::Small).with_variant(if self.rewrite_visible {
                            ButtonVariant::Primary
                        } else {
                            ButtonVariant::Ghost
                        })
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.toggle_rewrite_panel(cx);
                            }))
                    })
                    .child({
                        Button::new("reset-filter-btn").label("重置过滤").with_size(Size::Small).with_variant(ButtonVariant::Ghost)
                            .disabled(!has_active_filter)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.reset_filters(cx);
                            }))
                    })
                    .child({
                        Button::new("clear-btn").label("清空记录").with_size(Size::Small).with_variant(ButtonVariant::Danger)
                            .disabled(total == 0)
                            .on_click(cx.listener(|panel, _, _, cx| {
                                panel.clear_all(cx);
                            }))
                    }),
            )
            // ── Main content: filter + list + detail ──
            .child(
                div()
                    .flex_1()
                    .flex()
                    .gap_3()
                    .min_h(px(0.0))
                    .min_w(px(0.0))
                    // ── Left filter panel ──
                    .child(
                        div()
                            .w(px(260.0))
                            .rounded(theme::radius_lg())
                            .bg(ui::bg_surface(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .p_3()
                            .flex()
                            .flex_col()
                            .min_h(px(0.0))
                            .overflow_y_scrollbar()
                            .gap_3()
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .gap_2()
                                    .child(section_label("连接向导", cx))
                                    .child(proxy_value_row(
                                        "本机",
                                        local_proxy.clone(),
                                        small_action("copy-local-proxy", "复制", cx).on_click(
                                            cx.listener(|panel, _, _, cx| {
                                                panel.copy_local_proxy(cx);
                                            }),
                                        ),
                                        cx,
                                    ))
                                    .child(proxy_value_row(
                                        "移动端",
                                        lan_proxy.clone(),
                                        small_action("copy-lan-proxy", "复制", cx).on_click(
                                            cx.listener(|panel, _, _, cx| {
                                                panel.copy_lan_proxy(cx);
                                            }),
                                        ),
                                        cx,
                                    ))
                                    .child(
                                        div()
                                            .rounded(theme::radius_md())
                                            .bg(ui::bg_subtle(cx))
                                            .border_1()
                                            .border_color(ui::border_light(cx))
                                            .p_2()
                                            .flex()
                                            .flex_col()
                                            .gap_1()
                                            .child(guide_step(
                                                "1",
                                                if engine_running {
                                                    "代理已运行，保持此窗口打开"
                                                } else {
                                                    "先点击右上角启动代理"
                                                },
                                                cx,
                                            ))
                                            .child(guide_step(
                                                "2",
                                                "桌面应用填本机地址，手机需同一局域网并填移动端地址",
                                                cx,
                                            ))
                                            .child(guide_step(
                                                "3",
                                                "手机设置代理后访问下载地址，安装并信任 Qingqi CA",
                                                cx,
                                            ))
                                            .child(guide_step(
                                                "4",
                                                "遇到证书固定的 App 时，该请求可能无法解密",
                                                cx,
                                            )),
                                    )
                                    .child(section_label("HTTPS 证书", cx))
                                    .child(
                                        div()
                                            .rounded(theme::radius_md())
                                            .bg(ui::bg_subtle(cx))
                                            .border_1()
                                            .border_color(ui::border_light(cx))
                                            .p_2()
                                            .flex()
                                            .flex_col()
                                            .gap_2()
                                            .child(value_line(
                                                "状态",
                                                certificate_status.label().to_string(),
                                                if certificate_status
                                                    == CertificateStatus::Installed
                                                {
                                                    ui::success(cx).into()
                                                } else {
                                                    ui::warning(cx).into()
                                                },
                                                cx,
                                            ))
                                            .child(value_line(
                                                "手机访问",
                                                cert_download_url.clone(),
                                                tokens(cx).primary.into(),
                                                cx,
                                            ))
                                            .child(value_line(
                                                "移动证书",
                                                short_path(&mobile_cert_path),
                                                ui::text_primary(cx).into(),
                                                cx,
                                            ))
                                            .child(
                                                div()
                                                    .flex()
                                                    .gap_1()
                                                    .child(
                                                        small_action(
                                                            "copy-cert-download-url",
                                                            "复制下载地址",
                                                            cx,
                                                        )
                                                        .on_click(cx.listener(|panel, _, _, cx| {
                                                            panel.copy_cert_download_url(cx);
                                                        })),
                                                    )
                                                    .child(
                                                        small_action(
                                                            "copy-cert-path",
                                                            "复制证书路径",
                                                            cx,
                                                        )
                                                        .on_click(cx.listener(|panel, _, _, cx| {
                                                            panel.copy_cert_path(cx);
                                                        })),
                                                    ),
                                            )
                                            .child(div().flex().gap_1().child(
                                                small_action("open-cert-dir", "打开目录", cx).on_click(
                                                    cx.listener(|panel, _, _, cx| {
                                                        panel.open_certificate_dir(cx);
                                                    }),
                                                ),
                                            ))
                                            .child(
                                                div()
                                                    .flex()
                                                    .gap_1()
                                                    .child(
                                                        small_action(
                                                            "copy-install-command",
                                                            "复制安装命令",
                                                            cx,
                                                        )
                                                        .on_click(cx.listener(|panel, _, _, cx| {
                                                            panel.copy_install_command(cx);
                                                        })),
                                                    )
                                                    .child(
                                                        small_action(
                                                            "refresh-cert-status",
                                                            "刷新状态",
                                                            cx,
                                                        )
                                                        .on_click(cx.listener(|panel, _, _, cx| {
                                                            panel.refresh_certificate_status(cx);
                                                        })),
                                                    ),
                                            ),
                                    ),
                            )
                            .child(Divider::horizontal().color(ui::border_light(cx)))
                            .child(
                                div()
                                    .rounded(theme::radius_md())
                                    .bg(ui::bg_subtle(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .child(capture_input(search_input.clone())),
                            )
                            .child(
                                div()
                                    .rounded(theme::radius_md())
                                    .bg(ui::bg_subtle(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .child(capture_input(host_input.clone())),
                            )
                            // Method filter chips
                            .child(div().flex().flex_wrap().gap_1().children(
                                ["GET", "POST", "PUT", "DELETE"].iter().map(|&m| {
                                    let active = filter_method == m;
                                    let color = theme::http_method_color(m, dark);
                                    let chip_bg: gpui::Hsla = if active {
                                        theme::rgba_with_alpha(color, 0.18)
                                    } else {
                                        theme::rgba_with_alpha(ui::bg_subtle(cx).into(), 1.0)
                                    };
                                    div()
                                        .id(SharedString::from(format!("method-chip-{m}")))
                                        .px_2()
                                        .h(px(22.0))
                                        .rounded(px(999.0))
                                        .bg(chip_bg)
                                        .border_1()
                                        .border_color(if active {
                                            color
                                        } else {
                                            ui::border_light(cx).into()
                                        })
                                        .flex()
                                        .items_center()
                                        .justify_center()
                                        .text_size(px(11.0))
                                        .text_color(if active {
                                            color
                                        } else {
                                            ui::text_secondary(cx).into()
                                        })
                                        .font_weight(if active {
                                            gpui::FontWeight::SEMIBOLD
                                        } else {
                                            gpui::FontWeight::NORMAL
                                        })
                                        .cursor_pointer()
                                        .on_click(cx.listener(move |panel, _, _, cx| {
                                            panel.toggle_method_filter(m, cx);
                                        }))
                                        .child(m)
                                }),
                            ))
                            // Toggle chips row
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child({
                                        let active = filter_error_only;
                                        let color = ui::danger(cx).into();
                                        let chip_bg: gpui::Hsla = if active {
                                            theme::rgba_with_alpha(color, 0.18)
                                        } else {
                                            theme::rgba_with_alpha(ui::bg_subtle(cx).into(), 1.0)
                                        };
                                        div()
                                            .id("error-toggle")
                                            .px_2()
                                            .h(px(22.0))
                                            .rounded(px(999.0))
                                            .bg(chip_bg)
                                            .border_1()
                                            .border_color(if active {
                                                color
                                            } else {
                                                ui::border_light(cx).into()
                                            })
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(11.0))
                                            .text_color(if active {
                                                color
                                            } else {
                                                ui::text_secondary(cx).into()
                                            })
                                            .cursor_pointer()
                                            .on_click(cx.listener(|panel, _, _, cx| {
                                                panel.toggle_error_only(cx);
                                            }))
                                            .child("错误")
                                    })
                                    .child({
                                        let active = filter_https_only;
                                        let color = ui::success(cx).into();
                                        let chip_bg: gpui::Hsla = if active {
                                            theme::rgba_with_alpha(color, 0.18)
                                        } else {
                                            theme::rgba_with_alpha(ui::bg_subtle(cx).into(), 1.0)
                                        };
                                        div()
                                            .id("https-toggle")
                                            .px_2()
                                            .h(px(22.0))
                                            .rounded(px(999.0))
                                            .bg(chip_bg)
                                            .border_1()
                                            .border_color(if active {
                                                color
                                            } else {
                                                ui::border_light(cx).into()
                                            })
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(11.0))
                                            .text_color(if active {
                                                color
                                            } else {
                                                ui::text_secondary(cx).into()
                                            })
                                            .cursor_pointer()
                                            .on_click(cx.listener(|panel, _, _, cx| {
                                                panel.toggle_https_only(cx);
                                            }))
                                            .child("HTTPS")
                                    })
                                    .child({
                                        let active = filter_hide_static;
                                        let color = ui::warning(cx).into();
                                        let chip_bg: gpui::Hsla = if active {
                                            theme::rgba_with_alpha(color, 0.18)
                                        } else {
                                            theme::rgba_with_alpha(ui::bg_subtle(cx).into(), 1.0)
                                        };
                                        div()
                                            .id("hide-static-toggle")
                                            .px_2()
                                            .h(px(22.0))
                                            .rounded(px(999.0))
                                            .bg(chip_bg)
                                            .border_1()
                                            .border_color(if active {
                                                color
                                            } else {
                                                ui::border_light(cx).into()
                                            })
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(11.0))
                                            .text_color(if active {
                                                color
                                            } else {
                                                ui::text_secondary(cx).into()
                                            })
                                            .cursor_pointer()
                                            .on_click(cx.listener(|panel, _, _, cx| {
                                                panel.toggle_hide_static(cx);
                                            }))
                                            .child("隐藏静态")
                                    }),
                            )
                            .child(Divider::horizontal().color(ui::border_light(cx)))
                            .child(ui::metric_pill(
                                "总计",
                                format!("{total}"),
                                PluginAccent::Cyan,
                                cx,
                            ))
                            .child(ui::metric_pill(
                                "当前页",
                                format!("{page_count}"),
                                PluginAccent::Blue,
                                cx,
                            )),
                    )
                    // ── Center: exchange list / tree view ──
                    .child(
                        div()
                            .flex_1()
                            .min_w(px(0.0))
                            .min_h(px(0.0))
                            .rounded(theme::radius_lg())
                            .bg(ui::bg_surface(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .flex()
                            .flex_col()
                            // Table header
                            .child(
                                div()
                                    .h(px(30.0))
                                    .px_3()
                                    .bg(ui::bg_subtle(cx))
                                    .rounded_t(theme::radius_lg())
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_secondary(cx))
                                    .child(if self.tree_view_mode {
                                        div().flex_1().child("Domain / Request")
                                    } else {
                                        div()
                                            .child(div().w(px(58.0)).child("时间"))
                                            .child(div().w(px(54.0)).child("方法"))
                                            .child(div().w(px(130.0)).child("Host"))
                                            .child(div().flex_1().child("URL"))
                                            .child(
                                                div()
                                                    .w(px(48.0))
                                                    .text_align(gpui::TextAlign::Right)
                                                    .child("状态"),
                                            )
                                            .child(
                                                div()
                                                    .w(px(70.0))
                                                    .text_align(gpui::TextAlign::Right)
                                                    .child("大小"),
                                            )
                                            .child(
                                                div()
                                                    .w(px(62.0))
                                                    .text_align(gpui::TextAlign::Right)
                                                    .child("耗时"),
                                            )
                                    }),
                            )
                            // List or tree or empty state
                            .child(if self.tree_view_mode {
                                self.render_tree_view(selected_id, dark, cx)
                            } else if exchanges.is_empty() {

                                div()
                                    .flex_1()
                                    .min_h(px(0.0))
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .child(components::empty_state(
                                        "icons/capture.svg",
                                        if has_active_filter {
                                            "暂无匹配记录"
                                        } else {
                                            "暂无抓包记录"
                                        },
                                        if has_active_filter {
                                            "当前过滤条件无匹配记录"
                                        } else {
                                            "暂无抓包记录 — 请先接入代理捕获引擎"
                                        },
                                        cx,
                                    ))
                                    .into_any_element()
                            } else {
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
                                            .children(exchanges.iter().enumerate().map(
                                                 |(i, ex)| {
                                                     let selected = selected_id == Some(ex.id);
                                                     let ex_id = ex.id;
                                                     let method_color = theme::http_method_color(&ex.method, dark);
                                                     let status_color = CaptureView::status_color(
                                                         ex.status,
                                                         cx,
                                                     );
                                                     let timestamp = ex.timestamp.clone();
                                                     let method = ex.method.clone();
                                                     let host = ex.host.clone();
                                                     let url = ex.url.clone();
                                                     let status = ex.status;
                                                     let size = ex.formatted_size();
                                                     let duration = ex.formatted_duration();
                                                     let is_video = is_video_exchange(ex);
                                                     let video_url = ex.url.clone();

                                                     div()
                                                         .id(("exchange-row", ex_id as u64))
                                                        .h(px(32.0))
                                                        .px_3()
                                                        .bg(if selected {
                                                            tokens(cx).primary
                                                        } else if i % 2 == 0 {
                                                            ui::bg_surface(cx)
                                                        } else {
                                                            ui::bg_subtle(cx)
                                                        })
                                                        .hover(|s| {
                                                            s.bg(ui::bg_hover(cx))
                                                                .cursor_pointer()
                                                        })
                                                        .flex()
                                                        .items_center()
                                                        .gap_2()
                                                        .text_size(px(11.0))
                                                        .font_family(font_mono())
                                                        .cursor_pointer()
                                                        .on_click(cx.listener(
                                                            move |panel, _, _, cx| {
                                                                panel.select_exchange(ex_id, cx);
                                                            },
                                                        ))
                                                        .child(
                                                            div()
                                                                .w(px(58.0))
                                                                .text_color(
                                                                    ui::text_secondary(cx),
                                                                )
                                                                .child(if timestamp.len() >= 16 {
                                                                    timestamp[11..16].to_string()
                                                                } else {
                                                                    timestamp
                                                                }),
                                                        )
                                                        .child(
                                                            div()
                                                                .w(px(54.0))
                                                                .text_color(method_color)
                                                                .font_weight(
                                                                    gpui::FontWeight::SEMIBOLD,
                                                                )
                                                                .child(method),
                                                        )
                                                        .child(
                                                            div()
                                                                .w(px(130.0))
                                                                .text_color(
                                                                    ui::text_primary(cx),
                                                                )
                                                                .overflow_hidden()
                                                                .text_ellipsis()
                                                                .child(host),
                                                        )
                                                        .child(
                                                            div()
                                                                .flex_1()
                                                                .text_color(
                                                                    ui::text_primary(cx),
                                                                )
                                                                .overflow_hidden()
                                                                .text_ellipsis()
                                                                .child(url),
                                                        )
                                                        .child(
                                                            div()
                                                                .w(px(48.0))
                                                                .text_align(
                                                                    gpui::TextAlign::Right,
                                                                )
                                                                .text_color(if status > 0 {
                                                                    status_color
                                                                } else {
                                                                    ui::text_secondary(cx).into()
                                                                })
                                                                .font_weight(if status >= 400 {
                                                                    gpui::FontWeight::SEMIBOLD
                                                                } else {
                                                                    gpui::FontWeight::NORMAL
                                                                })
                                                                .child(if status > 0 {
                                                                    status.to_string()
                                                                } else {
                                                                    "-".to_string()
                                                                }),
                                                        )
                                                        .child(
                                                            div()
                                                                .w(px(70.0))
                                                                .text_align(
                                                                    gpui::TextAlign::Right,
                                                                )
                                                                .text_color(
                                                                    ui::text_secondary(cx),
                                                                )
                                                                .child(size),
                                                        )
                                                         .child(
                                                             div()
                                                                 .w(px(62.0))
                                                                 .text_align(
                                                                     gpui::TextAlign::Right,
                                                                 )
                                                                 .text_color(
                                                                     ui::text_secondary(cx),
                                                                 )
                                                                 .child(duration),
                                                         )
                                                         .child(if is_video {
                                                             let vid_url = video_url.clone();
                                                             div()
                                                                 .id(("video-dl", ex_id as u64))
                                                                 .w(px(24.0))
                                                                 .h(px(20.0))
                                                                 .rounded(theme::radius_sm())
                                                                 .flex()
                                                                 .items_center()
                                                                 .justify_center()
                                                                 .text_size(px(12.0))
                                                                 .text_color(ui::info(cx))
                                                                 .cursor_pointer()
                                                                 .hover(|s| s.bg(theme::rgba_with_alpha(ui::info(cx).into(), 0.1)))
                                                                 .on_click(cx.listener(move |panel, _, _, cx| {
                                                                     panel.copy_text(vid_url.clone(), "已复制视频链接", cx);
                                                                 }))
                                                                 .child("⬇")
                                                                 .into_any_element()
                                                         } else {
                                                             div().w(px(0.0)).into_any_element()
                                                         })
                                                 },
                                             )),
                                    )
                                    // Pagination row
                                    .child(
                                        div()
                                            .h(px(30.0))
                                            .px_3()
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .gap_3()
                                            .border_t_1()
                                            .border_color(ui::border_light(cx))
                                            .text_size(px(11.0))
                                            .child({
                                                let prev_link = div()
                                                    .id("prev-page")
                                                    .text_color(if has_prev {
                                                        tokens(cx).primary
                                                    } else {
                                                        ui::text_tertiary(cx)
                                                    })
                                                    .child("上一页");
                                                if has_prev {
                                                    prev_link.cursor_pointer().on_click(
                                                        cx.listener(|panel, _, _, cx| {
                                                            panel.prev_page(cx);
                                                        }),
                                                    )
                                                } else {
                                                    prev_link
                                                }
                                            })
                                            .child(
                                                div()
                                                    .text_color(ui::text_secondary(cx))
                                                    .child(format!(
                                                        "{}–{} / {}",
                                                        offset + 1,
                                                        (offset + PAGE_SIZE).min(total),
                                                        total
                                                    )),
                                            )
                                            .child({
                                                let next_link = div()
                                                    .id("next-page")
                                                    .text_color(if has_next {
                                                        tokens(cx).primary
                                                    } else {
                                                        ui::text_tertiary(cx)
                                                    })
                                                    .child("下一页");
                                                if has_next {
                                                    next_link.cursor_pointer().on_click(
                                                        cx.listener(|panel, _, _, cx| {
                                                            panel.next_page(cx);
                                                        }),
                                                    )
                                                } else {
                                                    next_link
                                                }
                                            }),
                                    )
                                    .into_any_element()
                            }),
                    )
                    // ── Right detail panel ──
                    .child(
                        div()
                            .w(px(340.0))
                            .min_h(px(0.0))
                            .rounded(theme::radius_lg())
                            .bg(ui::bg_surface(cx))
                            .border_1()
                            .border_color(ui::border_light(cx))
                            .p_3()
                            .flex()
                            .flex_col()
                            .gap_2()
                            // URL header line
                            .child(match selected_detail {
                                Some(ref detail) => div()
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .child(
                                        div()
                                            .text_size(px(11.0))
                                            .font_weight(gpui::FontWeight::SEMIBOLD)
                                            .text_color(theme::http_method_color(&detail.method, dark))
                                            .font_family(font_mono())
                                            .child(detail.method.clone()),
                                    )
                                    .child(
                                        div()
                                            .flex_1()
                                            .text_size(px(11.0))
                                            .font_family(font_mono())
                                            .text_color(ui::text_primary(cx))
                                            .overflow_hidden()
                                            .text_ellipsis()
                                            .child(detail.url.clone()),
                                    )
                                    .into_any_element(),
                                None => div()
                                    .text_size(px(11.0))
                                    .text_color(ui::text_tertiary(cx))
                                    .child("未选择记录")
                                    .into_any_element(),
                            })
                            .child(match selected_detail {
                                Some(ref detail) => div()
                                    .rounded(theme::radius_md())
                                    .bg(ui::bg_subtle(cx))
                                    .border_1()
                                    .border_color(ui::border_light(cx))
                                    .p_2()
                                    .flex()
                                    .gap_3()
                                    .text_size(px(11.0))
                                    .children(vec![
                                        detail_mini(
                                            "状态",
                                            &if detail.status > 0 {
                                                detail.status.to_string()
                                            } else {
                                                "-".to_string()
                                            },
                                            CaptureView::status_color(detail.status, cx),
                                            cx,
                                        ),
                                        detail_mini(
                                            "耗时",
                                            &detail.formatted_duration(),
                                            ui::text_primary(cx),
                                            cx,
                                        ),
                                        detail_mini(
                                            "请求",
                                            &crate::model::format_bytes(detail.request_size),
                                            ui::text_primary(cx),
                                            cx,
                                        ),
                                        detail_mini(
                                            "响应",
                                            &crate::model::format_bytes(detail.response_size),
                                            ui::text_primary(cx),
                                            cx,
                                        ),
                                    ])
                                    .into_any_element(),
                                None => div().into_any_element(),
                            })
                            // Action buttons row
                            .child(match selected_detail {
                                Some(ref detail) => {
                                    let exchange = detail.clone();
                                    div()
                                        .flex()
                                        .gap_1()
                                        .child(
                                            small_action("copy-as-curl", "复制为 cURL", cx).on_click(
                                                cx.listener(move |panel, _, _, cx| {
                                                    panel.copy_as_curl(&exchange, cx);
                                                }),
                                            ),
                                        )
                                        .into_any_element()
                                }
                                None => div().into_any_element(),
                            })
                            // Tab bar
                            .child(
                                div()
                                    .h(px(28.0))
                                    .rounded(theme::radius_sm())
                                    .bg(ui::bg_subtle(cx))
                                    .flex()
                                    .gap_px()
                                    .children(DetailTab::ALL.iter().map(|&tab| {
                                        let active = detail_tab == tab;
                                        let label = tab.label();
                                        div()
                                            .id(SharedString::from(format!("detail-tab-{label}")))
                                            .flex_1()
                                            .h(px(28.0))
                                            .rounded(theme::radius_sm())
                                            .bg(if active {
                                                if tokens(cx).is_dark() {
                                                    tokens(cx).primary
                                                } else {
                                                    Theme::global(cx).primary_hover
                                                }
                                            } else {
                                                ui::bg_subtle(cx)
                                            })
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(11.0))
                                            .text_color(if active {
                                                Theme::global(cx).primary_active
                                            } else {
                                                ui::text_secondary(cx)
                                            })
                                            .font_weight(if active {
                                                gpui::FontWeight::SEMIBOLD
                                            } else {
                                                gpui::FontWeight::NORMAL
                                            })
                                            .cursor_pointer()
                                            .hover(|s| {
                                                if !active {
                                                    s.bg(ui::bg_subtle(cx))
                                                } else {
                                                    s
                                                }
                                            })
                                            .on_click(cx.listener(move |panel, _, _, cx| {
                                                panel.set_detail_tab(tab, cx);
                                            }))
                                            .child(label)
                                    })),
                            )
                            // Tab content
                            .child(
                                div()
                                    .flex_1()
                                    .min_h(px(0.0))
                                    .overflow_y_scrollbar()
                                    .child(match selected_detail {
                                        Some(ref detail) => {
                                            render_detail_tab_content(detail_tab, detail, cx)
                                        }
                                        None => div()
                                            .flex_1()
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(12.0))
                                            .text_color(ui::text_tertiary(cx))
                                            .child("选择一条记录查看详情")
                                            .into_any_element(),
                                    }),
                            ),
                    ),
            )
            // ── Performance panel ──
            .child(if self.performance_visible {
                self.render_performance_panel(cx)
            } else {
                div().into_any_element()
            })
            // ── Composer panel ──
            .child(if composer_visible {
                let method_options = ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"];
                div()
                    .flex()
                    .flex_col()
                    .gap_2()
                    .rounded(theme::radius_lg())
                    .bg(ui::bg_surface(cx))
                    .border_1()
                    .border_color(ui::border_light(cx))
                    .p_3()
                    // Method + URL + Send row
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_2()
                            .child(
                                div()
                                    .flex()
                                    .gap_1()
                                    .child(section_label("方法", cx))
                                    .child(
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
                                                    .text_color(theme::http_method_color(&composer_method, dark))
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
                            .child(div().flex_1().child(
                                Input::new(&composer_url)
                                    .appearance(false)
                                    .bordered(false)
                                    .focus_bordered(false)
                                    .h(px(28.0))
                                    .text_size(px(11.0))
                                    .font_family(ui::font_mono())
                            ))
                            .child(
                                Button::new("composer-send-btn")
                                    .label(if composer_sending { "发送中..." } else { "发送" })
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
                                            .font_family(ui::font_mono())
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
                                        Input::new(&composer_body)
                                            .appearance(false)
                                            .bordered(false)
                                            .focus_bordered(false)
                                            .w(px(260.0))
                                            .h(px(98.0))
                                            .text_size(px(11.0))
                                            .font_family(ui::font_mono())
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
                            .child(
                                render_composer_response(composer_response, cx),
                            ),
                    )
                    .into_any_element()
            } else {
                div().into_any_element()
            })
            // ── Breakpoint panel ──
            .child(if self.breakpoint_visible {
                self.render_breakpoint_panel(cx)
            } else {
                div().into_any_element()
            })
            // ── Throttle panel ──
            .child(if self.throttle_visible {
                self.render_throttle_panel(cx)
            } else {
                div().into_any_element()
            })
            // ── Rewrite panel ──
            .child(if self.rewrite_visible {
                self.render_rewrite_panel(cx)
            } else {
                div().into_any_element()
            })
            // ── Status bar ──
            .child(ui::status_bar(
                self.status_text(),
                if notice.is_some() {
                    ui::warning(cx)
                } else if exchanges.is_empty() {
                    ui::text_tertiary(cx)
                } else {
                    ui::text_secondary(cx)
                },
                cx,
            ))
    }
}

mod core;
mod detail;
mod panel_render;
mod panels;
mod widgets;

use self::detail::*;
use self::widgets::*;
