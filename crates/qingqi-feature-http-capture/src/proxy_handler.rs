use std::{
    net::IpAddr,
    sync::{Arc, Mutex, RwLock},
    time::Instant,
};

use http_body_util::BodyExt;
use hudsucker::{
    Body, HttpContext, HttpHandler, RequestOrResponse,
    hyper::{Request, Response},
};
use serde_json;

use crate::{
    breakpoint::BreakpointManager, manifest, mock_engine::MockEngine, mock_enhanced,
    rewrite::RewriteEngine, store::CaptureStore, throttle::ThrottleManager,
};
use qingqi_plugin::events::{AppEventBus, AppEventKind};

/// 请求/响应体最大截取大小（1 MB）。
const MAX_BODY_SIZE: usize = 1_024 * 1_024;

/// 手机端证书下载入口的固定域名。
///
/// 手机把 HTTP 代理指向本机后访问 `http://qingqi.cert/...`，请求以绝对形式
/// （absolute-form）到达代理，无需 DNS 解析即可由代理就地应答。
const CERT_HOST: &str = "qingqi.cert";

/// 本地接入信息 —— 识别「发往代理自身」的请求。
///
/// 手机接入时有两类请求会打到代理自己：
/// 1. 未配置代理，浏览器直连 `http://<局域网IP>:<端口>/`（origin-form）；
/// 2. 已配置代理，浏览器访问同一个地址（absolute-form，authority 就是本机地址）。
///
/// 这类请求必须在本地应答（证书下载 / 引导页）。若按普通请求转发，代理会把
/// 请求再发给自己，形成自转发死循环 —— 手机侧表现为一直转圈直到超时，
/// 这也是「手机端抓包完全不成功」的第二个原因。
#[derive(Clone, Debug, Default)]
pub struct LocalAccess {
    port: u16,
    lan_ip: Option<String>,
}

impl LocalAccess {
    pub fn new(port: u16, lan_ip: Option<String>) -> Self {
        Self { port, lan_ip }
    }

    pub fn lan_ip(&self) -> Option<&str> {
        self.lan_ip.as_deref()
    }

    /// Host 是否属于本机（回环、未指定、局域网地址、固定证书域名）。
    fn is_self_host(&self, host: &str) -> bool {
        let host = host
            .trim()
            .trim_start_matches('[')
            .trim_end_matches(']')
            .to_ascii_lowercase();
        if host.is_empty() || host == CERT_HOST || host == "localhost" {
            return true;
        }
        match host.parse::<IpAddr>() {
            Ok(IpAddr::V4(ip)) => {
                ip.is_loopback()
                    || ip.is_unspecified()
                    || self.lan_ip.as_deref() == Some(host.as_str())
            }
            Ok(IpAddr::V6(ip)) => ip.is_loopback() || ip.is_unspecified(),
            Err(_) => false,
        }
    }

    /// authority 是否指向本机监听端口。
    fn is_self_authority(&self, authority: &hudsucker::hyper::http::uri::Authority) -> bool {
        // 证书专用域名不校验端口：`qingqi.cert` 只有代理能解析，任何端口都应本地应答。
        if authority.host().eq_ignore_ascii_case(CERT_HOST) {
            return true;
        }
        if !self.is_self_host(authority.host()) {
            return false;
        }
        // 显式带端口时必须是本代理端口，避免拦截本机其他服务。
        match authority.port_u16() {
            Some(port) => port == self.port,
            None => true,
        }
    }
}

/// 根 CA 的两种编码，按下载扩展名选择。
///
/// iOS / Android 的系统证书安装器对 `.crt` / `.cer` 期望 DER 编码；
/// PEM 只适合 `.pem`（或 mitmproxy 那种 `.pem` 直传用法）。
/// 之前不管什么路径都返回 PEM，手机端会出现「下载成功但无法安装」。
#[derive(Clone, Debug, Default)]
pub struct CaMaterial {
    pub pem: Arc<Vec<u8>>,
    /// DER 解析失败时为空，此时回退为 PEM。
    pub der: Arc<Vec<u8>>,
}

impl CaMaterial {
    pub fn new(pem: Vec<u8>, der: Vec<u8>) -> Self {
        Self {
            pem: Arc::new(pem),
            der: Arc::new(der),
        }
    }
}

/// 证书下载格式。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CertFormat {
    Der,
    Pem,
}

/// 本地应答的页面类型。
enum LocalPage {
    /// 下载根 CA 证书。
    Cert(CertFormat),
    /// 手机接入引导页。
    Landing,
    /// 本机地址上的其它路径，直接 404，避免自转发。
    NotFound,
}

/// hudsucker HTTP 处理器 — 捕获请求/响应数据并写入存储。
///
/// 在 `handle_request` 中先检查 Mock 规则，若匹配则直接返回模拟响应；
/// 否则转发到真实服务器。在 `handle_response` 中提取响应数据并持久化。
#[derive(Clone)]
pub struct ProxyHttpHandler {
    store: Arc<Mutex<CaptureStore>>,
    mock_engine: Arc<MockEngine>,
    enhanced_mock_engine: Arc<Mutex<mock_enhanced::EnhancedMockEngine>>,
    events: AppEventBus,
    ca: CaMaterial,
    breakpoint_manager: Arc<Mutex<BreakpointManager>>,
    throttle_manager: Arc<ThrottleManager>,
    rewrite_engine: Arc<RwLock<RewriteEngine>>,
    /// 本机接入信息（局域网地址 / 监听端口），用于本地应答证书与引导页。
    local: LocalAccess,
    pending: Option<CaptureContext>,
}

impl ProxyHttpHandler {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        store: Arc<Mutex<CaptureStore>>,
        mock_engine: Arc<MockEngine>,
        enhanced_mock_engine: Arc<Mutex<mock_enhanced::EnhancedMockEngine>>,
        events: AppEventBus,
        ca: CaMaterial,
        breakpoint_manager: Arc<Mutex<BreakpointManager>>,
        throttle_manager: Arc<ThrottleManager>,
        rewrite_engine: Arc<RwLock<RewriteEngine>>,
        local: LocalAccess,
    ) -> Self {
        Self {
            store,
            mock_engine,
            enhanced_mock_engine,
            events,
            ca,
            breakpoint_manager,
            throttle_manager,
            rewrite_engine,
            local,
            pending: None,
        }
    }

    /// 将捕获的交换记录写入存储并通知 UI。
    fn capture_and_store(
        &self,
        method: &str,
        url: &str,
        host: &str,
        status: i64,
        protocol: &str,
        duration_ms: i64,
        request_size: i64,
        response_size: i64,
        request_headers_json: &str,
        response_headers_json: &str,
        request_body: &str,
        response_body: &str,
        is_https: bool,
    ) {
        if let Ok(store) = self.store.lock() {
            if let Err(error) = store.insert(
                method,
                url,
                host,
                status,
                protocol,
                duration_ms,
                request_size,
                response_size,
                request_headers_json,
                response_headers_json,
                request_body,
                response_body,
                is_https,
            ) {
                // 写入失败（磁盘满 / 库被锁）必须留痕，否则表现为「抓不到任何请求」。
                tracing::warn!(url = %url, "写入抓包记录失败: {error}");
            }
        } else {
            tracing::warn!(url = %url, "抓包存储锁中毒，记录被丢弃");
        }

        // 通知 UI 刷新
        self.events
            .publish(manifest::PLUGIN_ID, AppEventKind::FeatureChanged);
    }

    /// 将 hyper HeaderMap 转换为 JSON 字符串。
    fn headers_to_json(headers: &hyper::HeaderMap) -> String {
        let entries: Vec<(String, String)> = headers
            .iter()
            .map(|(k, v)| {
                (
                    k.as_str().to_string(),
                    v.to_str().unwrap_or("[binary]").to_string(),
                )
            })
            .collect();
        serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string())
    }

    /// 截断过大的 body，超过 MAX_BODY_SIZE 部分替换为提示。
    fn truncate_body(bytes: &[u8]) -> String {
        if bytes.len() <= MAX_BODY_SIZE {
            String::from_utf8_lossy(bytes).to_string()
        } else {
            let truncated = String::from_utf8_lossy(&bytes[..MAX_BODY_SIZE]).to_string();
            format!(
                "{truncated}\n\n[截断: 原始大小 {} MB]",
                bytes.len() as f64 / (1024.0 * 1024.0)
            )
        }
    }

    /// 从 URL 中提取 Host。
    fn extract_host(uri: &hyper::Uri) -> String {
        uri.host().unwrap_or("unknown").to_string()
    }

    /// 从请求中取 Host（优先 URI authority，其次 Host 头，去掉端口）。
    fn request_host(req: &Request<Body>) -> Option<String> {
        if let Some(host) = req.uri().host() {
            return Some(host.to_string());
        }
        req.headers()
            .get(hyper::header::HOST)
            .and_then(|value| value.to_str().ok())
            .map(|value| match value.rsplit_once(':') {
                Some((host, port)) if port.chars().all(|c| c.is_ascii_digit()) => host.to_string(),
                _ => value.to_string(),
            })
    }

    /// 判断请求是否发往代理自身，并给出对应的本地页面。
    ///
    /// 返回 `None` 表示这是普通请求，应转发到真实服务器。
    fn local_page(&self, req: &Request<Body>) -> Option<LocalPage> {
        match req.uri().authority() {
            // absolute-form：经过代理的请求，只有目标是本机监听地址才算发给自己。
            Some(authority) => {
                if !self.local.is_self_authority(authority) {
                    return None;
                }
            }
            // origin-form：客户端把代理端口当成普通 HTTP 服务直连。
            None => {
                if let Some(host) = Self::request_host(req) {
                    if !self.local.is_self_host(&host) {
                        return None;
                    }
                }
            }
        }

        Some(match req.uri().path() {
            "/" | "/index.html" => LocalPage::Landing,
            "/qingqi-ca-cert.crt" | "/qingqi-ca-cert.cer" | "/ca.crt" => {
                LocalPage::Cert(CertFormat::Der)
            }
            "/qingqi-ca-cert.pem" => LocalPage::Cert(CertFormat::Pem),
            _ => LocalPage::NotFound,
        })
    }

    /// 兼容旧行为：判断是否是 qingqi.cert 的证书下载请求。
    ///
    /// 实际拦截逻辑已统一收敛到 `local_page`（支持直连局域网地址），
    /// 这里保留给单元测试锁定 `qingqi.cert` 的历史行为。
    #[cfg(test)]
    fn is_cert_download_request(req: &Request<Body>) -> bool {
        let host = Self::request_host(req)
            .unwrap_or_default()
            .to_ascii_lowercase();

        if host != CERT_HOST {
            return false;
        }

        matches!(
            req.uri().path(),
            "/" | "/qingqi-ca-cert.crt" | "/qingqi-ca-cert.pem"
        )
    }

    fn local_page_response(&self, page: LocalPage) -> Response<Body> {
        match page {
            LocalPage::Cert(format) => self.cert_download_response(format),
            LocalPage::Landing => self.landing_response(),
            LocalPage::NotFound => Self::text_response(
                hyper::StatusCode::NOT_FOUND,
                "404 该路径不属于抓包代理，证书下载请访问 /qingqi-ca-cert.crt",
            ),
        }
    }

    fn text_response(status: hyper::StatusCode, message: &str) -> Response<Body> {
        Response::builder()
            .status(status)
            .header(hyper::header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(hyper::header::CACHE_CONTROL, "no-store")
            .body(Body::from(message.to_string()))
            .unwrap_or_else(|_| Response::new(Body::empty()))
    }

    fn cert_download_response(&self, format: CertFormat) -> Response<Body> {
        let (bytes, content_type, filename) = match format {
            CertFormat::Der if !self.ca.der.is_empty() => (
                (*self.ca.der).clone(),
                "application/x-x509-ca-cert",
                "qingqi-ca-cert.crt",
            ),
            _ => (
                (*self.ca.pem).clone(),
                "application/x-pem-file",
                "qingqi-ca-cert.pem",
            ),
        };

        Response::builder()
            .status(hyper::StatusCode::OK)
            .header(hyper::header::CONTENT_TYPE, content_type)
            .header(
                hyper::header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{filename}\""),
            )
            .header(hyper::header::CACHE_CONTROL, "no-store")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| Response::new(Body::empty()))
    }

    /// 手机端接入引导页 —— 打开代理地址就能看到证书下载入口与安装步骤。
    fn landing_response(&self) -> Response<Body> {
        let proxy = match self.local.lan_ip() {
            Some(ip) => format!("http://{}:{}", ip, self.local.port),
            None => format!("http://127.0.0.1:{}", self.local.port),
        };
        let html = format!(
            r#"<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Qingqi 抓包代理</title>
<style>
:root{{color-scheme:light dark}}
body{{font:15px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
margin:0;padding:24px;background:#f5f6f8;color:#1c1d21}}
.card{{max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:22px 20px;
box-shadow:0 2px 12px rgba(0,0,0,.06)}}
h1{{font-size:18px;margin:0 0 4px}}
.sub{{color:#6b7280;font-size:13px;margin-bottom:18px}}
.btn{{display:block;text-align:center;background:#0d99ff;color:#fff;text-decoration:none;
padding:12px;border-radius:10px;font-weight:600;margin:14px 0}}
ol{{padding-left:20px;margin:0}}li{{margin:6px 0}}
code{{background:#eef1f5;border-radius:5px;padding:1px 5px;font-size:13px}}
.tip{{margin-top:16px;padding:12px;border-radius:10px;background:#fff7e6;color:#8a5a00;font-size:13px}}
</style></head><body><div class="card">
<h1>Qingqi 抓包代理</h1>
<div class="sub">当前代理地址：<code>{proxy}</code></div>
<a class="btn" href="/qingqi-ca-cert.crt">下载根证书 (.crt)</a>
<div class="sub" style="text-align:center;margin:-6px 0 14px">
安装失败时改用 <a href="/qingqi-ca-cert.pem">PEM 格式</a>
</div>
<ol>
<li>把手机 Wi-Fi 的 HTTP 代理设为 <code>{proxy}</code></li>
<li>点击上方按钮下载证书</li>
<li>iOS：设置 → 已下载描述文件 → 安装，再到 通用 → 关于本机 → 证书信任设置 打开完全信任</li>
<li>Android：设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书，选择刚下载的文件</li>
</ol>
<div class="tip">Android 7 以上系统默认不信任用户证书，App 内抓包需要该 App 主动允许用户 CA；
遇到证书固定（SSL Pinning）的 App 无法解密。</div>
</div></body></html>"#
        );

        Response::builder()
            .status(hyper::StatusCode::OK)
            .header(hyper::header::CONTENT_TYPE, "text/html; charset=utf-8")
            .header(hyper::header::CACHE_CONTROL, "no-store")
            .body(Body::from(html))
            .unwrap_or_else(|_| Response::new(Body::empty()))
    }
}

impl HttpHandler for ProxyHttpHandler {
    async fn handle_request(
        &mut self,
        _ctx: &HttpContext,
        req: Request<Body>,
    ) -> RequestOrResponse {
        let start = Instant::now();

        // 发往代理自身的请求（证书下载 / 手机引导页）就地应答，不能转发，否则自转发死循环。
        if matches!(*req.method(), hyper::Method::GET | hyper::Method::HEAD) {
            if let Some(page) = self.local_page(&req) {
                return RequestOrResponse::Response(self.local_page_response(page));
            }
        }
        // CONNECT 到本机地址同样要就地拒绝，避免隧道指向自己。
        if req.method() == hyper::Method::CONNECT {
            if let Some(authority) = req.uri().authority() {
                if self.local.is_self_authority(authority) {
                    return RequestOrResponse::Response(Self::text_response(
                        hyper::StatusCode::BAD_REQUEST,
                        "请勿把代理指向代理自身的端口",
                    ));
                }
            }
        }

        let method = req.method().to_string();
        let url = req.uri().to_string();
        let host = match Self::request_host(&req) {
            Some(host) => host,
            None => Self::extract_host(req.uri()),
        };
        let is_https = req.uri().scheme_str() == Some("https");
        let protocol = format!("{:?}", req.version());

        // 提取请求头
        let req_headers_json = Self::headers_to_json(req.headers());
        let req_headers: Vec<(String, String)> = req
            .headers()
            .iter()
            .map(|(k, v)| {
                (
                    k.as_str().to_string(),
                    v.to_str().unwrap_or("[binary]").to_string(),
                )
            })
            .collect();

        // Check for request breakpoint
        if self
            .breakpoint_manager
            .lock()
            .map(|m| m.check_request(&method, &url))
            .unwrap_or(false)
        {
            tracing::info!(url = %url, "Request breakpoint hit");
        }

        // Apply rewrite rules (URL rewrite)
        if let Ok(engine) = self.rewrite_engine.read() {
            if engine.matches(&method, &url) {
                tracing::info!("Rewrite rule matched: {method} {url}");
            }
        }

        // 1. Check Enhanced Mock Engine first (regex, file mapping)
        if let Some(mock_result) = self
            .enhanced_mock_engine
            .lock()
            .ok()
            .and_then(|mgr| mgr.match_request(&method, &url))
        {
            // Apply delay if configured
            if mock_result.delay_ms > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(mock_result.delay_ms)).await;
            }

            // Record mock exchange
            let duration_ms = start.elapsed().as_millis() as i64;
            let body_bytes = mock_result.body.as_bytes();
            let response_headers_json =
                serde_json::to_string(&mock_result.headers).unwrap_or_else(|_| "[]".to_string());

            self.capture_and_store(
                &method,
                &url,
                &host,
                mock_result.status as i64,
                &protocol,
                duration_ms,
                0,
                body_bytes.len() as i64,
                &req_headers_json,
                &response_headers_json,
                "",
                &mock_result.body,
                is_https,
            );

            // Build response
            let mut resp_builder = Response::builder().status(mock_result.status);
            for (name, value) in &mock_result.headers {
                resp_builder = resp_builder.header(name.as_str(), value.as_str());
            }
            return RequestOrResponse::Response(
                resp_builder.body(Body::from(mock_result.body)).unwrap(),
            );
        }

        // 2. 检查 Mock 规则 — 匹配时直接返回模拟响应
        if let Some(mock_result) = self.mock_engine.match_request(&method, &url, &req_headers) {
            // 模拟延迟
            if mock_result.delay_ms > 0 {
                tokio::time::sleep(std::time::Duration::from_millis(
                    mock_result.delay_ms as u64,
                ))
                .await;
            }

            let duration_ms = start.elapsed().as_millis() as i64;
            let body_bytes = mock_result.body.as_bytes();
            let response_headers_json =
                serde_json::to_string(&mock_result.headers).unwrap_or_else(|_| "[]".to_string());

            // 记录 Mock 交换
            self.capture_and_store(
                &method,
                &url,
                &host,
                mock_result.status,
                &protocol,
                duration_ms,
                0, // 请求大小（Mock 不记录真实请求体）
                body_bytes.len() as i64,
                &req_headers_json,
                &response_headers_json,
                "",
                &mock_result.body,
                is_https,
            );

            // 构建模拟响应
            let mut resp_builder = Response::builder().status(
                hyper::StatusCode::from_u16(mock_result.status as u16)
                    .unwrap_or(hyper::StatusCode::OK),
            );

            for (name, value) in &mock_result.headers {
                resp_builder = resp_builder.header(name.as_str(), value.as_str());
            }

            let resp = resp_builder.body(Body::from(mock_result.body)).unwrap();

            return RequestOrResponse::Response(resp);
        }

        // 2. 提取请求体
        let (parts, body) = req.into_parts();
        let collected = match body.collect().await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!("读取请求体失败: {e}");
                return RequestOrResponse::Request(Request::from_parts(parts, Body::empty()));
            }
        };
        let body_bytes = collected.to_bytes();
        let request_size = body_bytes.len() as i64;
        let request_body = Self::truncate_body(&body_bytes);

        // 重建 Request 并返回
        let new_req = Request::from_parts(parts, Body::from(body_bytes));
        self.pending = Some(CaptureContext {
            method: method.clone(),
            url: url.clone(),
            host: host.clone(),
            protocol: protocol.clone(),
            is_https,
            start,
            request_size,
            request_body,
            req_headers_json,
        });

        RequestOrResponse::Request(new_req)
    }

    async fn handle_response(&mut self, _ctx: &HttpContext, res: Response<Body>) -> Response<Body> {
        // 提取响应体
        let (parts, body) = res.into_parts();
        let collected = match body.collect().await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!("读取响应体失败: {e}");
                return Response::from_parts(parts, Body::empty());
            }
        };
        let body_bytes = collected.to_bytes();

        // Apply throttling if enabled
        if let Some(delay) = self.throttle_manager.calculate_delay(body_bytes.len()) {
            tokio::time::sleep(delay).await;
        }

        let response_size = body_bytes.len() as i64;
        let response_body = Self::truncate_body(&body_bytes);
        let response_headers_json = Self::headers_to_json(&parts.headers);
        let status = parts.status.as_u16() as i64;

        let capture_ctx = self.pending.take();

        // Check for response breakpoint
        if let Some(ref ctx) = capture_ctx {
            if self
                .breakpoint_manager
                .lock()
                .map(|m| m.check_response(&ctx.method, &ctx.url))
                .unwrap_or(false)
            {
                tracing::info!(url = %ctx.url, "Response breakpoint hit");
            }
        }

        match capture_ctx.as_ref() {
            Some(ctx) => {
                let duration_ms = ctx.start.elapsed().as_millis() as i64;

                self.capture_and_store(
                    &ctx.method,
                    &ctx.url,
                    &ctx.host,
                    status,
                    &ctx.protocol,
                    duration_ms,
                    ctx.request_size,
                    response_size,
                    &ctx.req_headers_json,
                    &response_headers_json,
                    &ctx.request_body,
                    &response_body,
                    ctx.is_https,
                );
            }
            None => {
                // 无法关联请求上下文（罕见情况），仍然记录响应
                tracing::debug!("响应无法关联到请求");
            }
        }

        // 重建 Response
        Response::from_parts(parts, Body::from(body_bytes))
    }

    /// 转发失败（DNS 失败、上游拒连、TLS 握手失败等）时也要落库。
    ///
    /// 之前直接使用默认实现：错误请求完全不出现在列表里，用户看到的是
    /// 「代理开着但一条都抓不到」，无从判断是不是证书没装好或目标不可达。
    fn handle_error(
        &mut self,
        _ctx: &HttpContext,
        err: hyper_util::client::legacy::Error,
    ) -> impl std::future::Future<Output = Response<Body>> + Send {
        let message = format!("代理转发失败: {err}");

        if let Some(ctx) = self.pending.take() {
            let duration_ms = ctx.start.elapsed().as_millis() as i64;
            self.capture_and_store(
                &ctx.method,
                &ctx.url,
                &ctx.host,
                hyper::StatusCode::BAD_GATEWAY.as_u16() as i64,
                &ctx.protocol,
                duration_ms,
                ctx.request_size,
                0,
                &ctx.req_headers_json,
                "[]",
                &ctx.request_body,
                &format!("[{message}]"),
                ctx.is_https,
            );
        } else {
            tracing::debug!("转发失败但无请求上下文: {err}");
        }

        let response = Response::builder()
            .status(hyper::StatusCode::BAD_GATEWAY)
            .header(hyper::header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(Body::from(message))
            .unwrap_or_else(|_| Response::new(Body::empty()));

        std::future::ready(response)
    }
}

/// 捕获上下文 — 在 handle_request 与 handle_response 之间传递信息。
///
/// 注意：hudsucker 每个请求都会 clone 一份 handler（`InternalProxy::clone` 在
/// `service_fn` 内逐请求发生），因此这个字段在同一次请求的
/// request/response 之间是有效的；不要把它改成跨请求共享的全局状态。
#[derive(Clone)]
struct CaptureContext {
    method: String,
    url: String,
    host: String,
    protocol: String,
    is_https: bool,
    start: Instant,
    request_size: i64,
    request_body: String,
    req_headers_json: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{mock_engine::MockEngine, mock_store::MockStore};
    use qingqi_plugin::{
        database::{DatabaseService, DatabaseSpec},
        storage::AppPaths,
    };
    use std::{
        fs,
        sync::{Arc, Mutex},
        time::{SystemTime, UNIX_EPOCH},
    };

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        let dir = std::env::temp_dir().join(format!("qingqi-proxy-handler-{label}-{nanos}"));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    fn handler_with_cert(cert: &[u8]) -> ProxyHttpHandler {
        let dir = temp_dir("cert");
        let database = Arc::new(DatabaseService::new(AppPaths::for_test(dir.clone())));
        let capture_key = qingqi_plugin::database::feature_database_key("http-capture", "capture");
        let mock_key = qingqi_plugin::database::feature_database_key("http-capture", "mock");
        database
            .register_database(DatabaseSpec::path(
                capture_key.clone(),
                dir.join("capture.db"),
            ))
            .unwrap();
        database
            .register_database(DatabaseSpec::path(mock_key.clone(), dir.join("mock.db")))
            .unwrap();

        let store = Arc::new(Mutex::new(
            CaptureStore::open(Arc::clone(&database), &capture_key).unwrap(),
        ));
        let mock_store = Arc::new(Mutex::new(
            MockStore::open(Arc::clone(&database), &mock_key).unwrap(),
        ));
        let mock_engine = Arc::new(MockEngine::new(mock_store));
        let breakpoint_manager = Arc::new(Mutex::new(BreakpointManager::new()));
        let throttle_manager = Arc::new(ThrottleManager::new());
        let rewrite_engine = Arc::new(RwLock::new(RewriteEngine::new()));
        let enhanced_mock_engine = Arc::new(Mutex::new(mock_enhanced::EnhancedMockEngine::new()));
        ProxyHttpHandler::new(
            store,
            mock_engine,
            enhanced_mock_engine,
            AppEventBus::new(),
            CaMaterial::new(cert.to_vec(), Vec::new()),
            breakpoint_manager,
            throttle_manager,
            rewrite_engine,
            LocalAccess::new(8899, Some("192.168.1.10".to_string())),
        )
    }

    #[test]
    fn qingqi_cert_host_is_handled_locally() {
        let req = Request::builder()
            .uri("http://qingqi.cert/qingqi-ca-cert.crt")
            .body(Body::empty())
            .unwrap();

        assert!(ProxyHttpHandler::is_cert_download_request(&req));
    }

    #[test]
    fn qingqi_cert_host_can_be_detected_from_host_header() {
        let req = Request::builder()
            .uri("/qingqi-ca-cert.pem")
            .header(hyper::header::HOST, "qingqi.cert:8899")
            .body(Body::empty())
            .unwrap();

        assert!(ProxyHttpHandler::is_cert_download_request(&req));
    }

    #[test]
    fn non_cert_hosts_are_forwarded_normally() {
        let req = Request::builder()
            .uri("http://example.com/qingqi-ca-cert.crt")
            .body(Body::empty())
            .unwrap();

        assert!(!ProxyHttpHandler::is_cert_download_request(&req));
    }

    #[test]
    fn direct_request_to_lan_address_serves_landing_page() {
        let handler = handler_with_cert(b"test-ca");
        // 手机未配置代理时直连代理端口：origin-form，URI 没有 authority。
        let req = Request::builder()
            .uri("/")
            .header(hyper::header::HOST, "192.168.1.10:8899")
            .body(Body::empty())
            .unwrap();

        assert!(matches!(handler.local_page(&req), Some(LocalPage::Landing)));
    }

    #[test]
    fn proxied_request_to_proxy_address_is_not_forwarded_to_itself() {
        let handler = handler_with_cert(b"test-ca");
        // 已配置代理时访问代理自身地址：absolute-form，authority 就是本机地址。
        let req = Request::builder()
            .uri("http://192.168.1.10:8899/qingqi-ca-cert.crt")
            .body(Body::empty())
            .unwrap();

        assert!(matches!(
            handler.local_page(&req),
            Some(LocalPage::Cert(CertFormat::Der))
        ));
    }

    #[test]
    fn external_host_on_proxy_port_is_still_forwarded() {
        let handler = handler_with_cert(b"test-ca");
        let req = Request::builder()
            .uri("http://example.com:8899/")
            .body(Body::empty())
            .unwrap();

        assert!(handler.local_page(&req).is_none());
    }

    #[test]
    fn unknown_path_on_lan_address_returns_not_found() {
        let handler = handler_with_cert(b"test-ca");
        let req = Request::builder()
            .uri("http://192.168.1.10:8899/api/test")
            .body(Body::empty())
            .unwrap();

        assert!(matches!(
            handler.local_page(&req),
            Some(LocalPage::NotFound)
        ));
    }

    #[tokio::test]
    async fn cert_download_response_returns_pem_when_no_der() {
        let handler = handler_with_cert(b"test-ca");
        // 只有 PEM、没有 DER 时，即使请求 .crt 也必须回退成 PEM，不能返回空内容。
        let response = handler.cert_download_response(CertFormat::Der);

        assert_eq!(response.status(), hyper::StatusCode::OK);
        assert_eq!(
            response.headers().get(hyper::header::CONTENT_TYPE).unwrap(),
            "application/x-pem-file"
        );
        let body = response.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(&body[..], b"test-ca");
    }
}
