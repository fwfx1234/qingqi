//! 通用小部件：状态徽标、指标卡、引导步骤、值行。

use gpui::{
    App, IntoElement, ParentElement, Styled, div, px,
};
use qingqi_ui::{theme, ui};

use super::*;

pub(super) fn extract_content_type(ex: &CapturedExchange) -> String {
    let headers: Vec<(String, String)> =
        serde_json::from_str(&ex.response_headers_json).unwrap_or_default();
    for (key, value) in &headers {
        if key.eq_ignore_ascii_case("content-type") {
            return value.clone();
        }
    }
    String::new()
}

pub(super) fn is_video_exchange(ex: &CapturedExchange) -> bool {
    let content_type = extract_content_type(ex);
    video_sniff::is_video_stream(&ex.url, &content_type, ex.response_size)
}



pub(super) fn build_setup_info(
    engine: &Arc<CaptureEngine>,
    ca_manager: &Arc<Mutex<CaManager>>,
    fallback_port: u16,
) -> CaptureSetupInfo {
    let proxy_state = engine.proxy_state();
    let port = proxy_state.port().unwrap_or(fallback_port);
    let lan_ip = detect_lan_ip().unwrap_or_else(|| "127.0.0.1".to_string());

    let (certificate_status, cert_path, mobile_cert_path, ca_dir, install_command) =
        match ca_manager.lock() {
            Ok(mut ca) => {
                ca.refresh_status();
                (
                    ca.status(),
                    ca.cert_file_path().display().to_string(),
                    ca.mobile_cert_file_path().display().to_string(),
                    ca.ca_dir().display().to_string(),
                    ca.install_command(),
                )
            }
            Err(_) => (
                CertificateStatus::NotGenerated,
                String::new(),
                String::new(),
                String::new(),
                None,
            ),
        };

    CaptureSetupInfo {
        proxy_state,
        certificate_status,
        local_endpoint: CaptureEndpoint {
            ip: "127.0.0.1".to_string(),
            port,
        },
        lan_endpoint: CaptureEndpoint { ip: lan_ip, port },
        cert_path,
        mobile_cert_path,
        cert_download_url: "http://qingqi.cert/qingqi-ca-cert.crt".to_string(),
        ca_dir,
        install_command,
    }
}

pub(super) fn detect_lan_ip() -> Option<String> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))).ok()?;
    socket.connect(SocketAddr::from(([8, 8, 8, 8], 80))).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_loopback() => Some(ip.to_string()),
        _ => None,
    }
}

pub(super) fn status_badge(label: &str, color: gpui::Rgba) -> gpui::AnyElement {
    div()
        .h(px(24.0))
        .px_2()
        .rounded(theme::radius_sm())
        .bg(theme::rgba_with_alpha(color, 0.12))
        .border_1()
        .border_color(theme::rgba_with_alpha(color, 0.35))
        .flex()
        .items_center()
        .justify_center()
        .text_size(px(11.0))
        .font_weight(gpui::FontWeight::SEMIBOLD)
        .text_color(color)
        .child(label.to_string())
        .into_any_element()
}

pub(super) fn section_label(label: &str, cx: &App) -> gpui::AnyElement {
    div()
        .text_size(px(11.0))
        .font_weight(gpui::FontWeight::SEMIBOLD)
        .text_color(ui::text_secondary(cx))
        .child(label.to_string())
        .into_any_element()
}

pub(super) fn proxy_value_row(
    label: &str,
    value: String,
    action: impl IntoElement,
    cx: &App,
) -> gpui::AnyElement {
    div()
        .rounded(theme::radius_md())
        .bg(ui::bg_subtle(cx))
        .border_1()
        .border_color(ui::border_light(cx))
        .p_2()
        .flex()
        .items_center()
        .gap_2()
        .child(
            div()
                .w(px(44.0))
                .text_size(px(11.0))
                .text_color(ui::text_secondary(cx))
                .child(label.to_string()),
        )
        .child(
            div()
                .flex_1()
                .font_family(ui::font_mono())
                .text_size(px(11.0))
                .text_color(ui::text_primary(cx))
                .overflow_hidden()
                .text_ellipsis()
                .child(value),
        )
        .child(action)
        .into_any_element()
}

pub(super) fn perf_metric_card(
    label: &str,
    value: &str,
    accent: PluginAccent,
    cx: &App,
) -> gpui::AnyElement {
    let color = ui::accent_color(accent);
    div()
        .flex_1()
        .rounded(theme::radius_md())
        .bg(theme::rgba_with_alpha(color.into(), 0.06))
        .border_1()
        .border_color(theme::rgba_with_alpha(color.into(), 0.15))
        .p_2()
        .flex()
        .flex_col()
        .gap_0p5()
        .child(
            div()
                .text_size(px(10.0))
                .text_color(ui::text_secondary(cx))
                .child(label.to_string()),
        )
                .child(
            div()
                .text_size(px(14.0))
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .text_color(gpui::Rgba::from(color))
                .font_family(ui::font_mono())
                .child(value.to_string()),
        )
        .into_any_element()
}

pub(super) fn small_action(id: &'static str, label: &str, _cx: &App) -> Button {
    Button::new(id)
        .label(label.to_string())
        .with_size(Size::Small)
        .with_size(Size::XSmall)
}

pub(super) fn capture_input(state: Entity<InputState>) -> Input {
    Input::new(&state)
        .appearance(false)
        .bordered(false)
        .focus_bordered(false)
        .h(px(32.0))
        .text_size(px(12.0))
}

pub(super) fn guide_step(index: &str, text: &str, cx: &App) -> gpui::AnyElement {
    div()
        .flex()
        .items_start()
        .gap_2()
        .child(
            div()
                .w(px(18.0))
                .h(px(18.0))
                .rounded(theme::radius_sm())
                .bg(Theme::global(cx).primary_hover)
                .flex()
                .items_center()
                .justify_center()
                .text_size(px(10.0))
                .font_weight(gpui::FontWeight::SEMIBOLD)
                .text_color(Theme::global(cx).primary_active)
                .child(index.to_string()),
        )
        .child(
            div()
                .flex_1()
                .text_size(px(11.0))
                .line_height(px(16.0))
                .text_color(ui::text_secondary(cx))
                .child(text.to_string()),
        )
        .into_any_element()
}

pub(super) fn value_line(label: &str, value: String, value_color: gpui::Rgba, cx: &App) -> gpui::AnyElement {
    div()
        .flex()
        .items_center()
        .gap_2()
        .text_size(px(11.0))
        .child(
            div()
                .w(px(56.0))
                .text_color(ui::text_secondary(cx))
                .child(label.to_string()),
        )
        .child(
            div()
                .flex_1()
                .font_family(ui::font_mono())
                .text_color(value_color)
                .overflow_hidden()
                .text_ellipsis()
                .child(value),
        )
        .into_any_element()
}

pub(super) fn short_path(path: &str) -> String {
    let path = path.trim();
    if path.is_empty() {
        return String::from("-");
    }
    std::path::Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .map(|name| format!(".../{name}"))
        .unwrap_or_else(|| path.to_string())
}
