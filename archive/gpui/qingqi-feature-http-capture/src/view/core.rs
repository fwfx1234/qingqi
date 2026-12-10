//! 视图生命周期、代理启停、证书操作与数据刷新。

use gpui::{AppContext, Context, Window};
use qingqi_ui::components::input::InputState;

use super::*;

impl CaptureView {
    pub fn new(
        store: Arc<Mutex<CaptureStore>>,
        engine: Arc<CaptureEngine>,
        _mock_store: Arc<Mutex<MockStore>>,
        ca_manager: Arc<Mutex<CaManager>>,
        events: AppEventBus,
        cx: &mut Context<Self>,
    ) -> Self {
        let setup_info = build_setup_info(&engine, &ca_manager, DEFAULT_PROXY_PORT);
        let mut this = Self {
            store,
            engine,
            ca_manager,
            search_input: None,
            host_input: None,
            filter: FilterState::default(),
            exchanges: Vec::new(),
            total: 0,
            selected_id: None,
            selected_detail: None,
            detail_tab: DetailTab::Overview,
            offset: 0,
            engine_running: setup_info.is_running(),
            engine_port: setup_info.port(),
            setup_info,
            notice: None,
            loading: false,
            load_generation: 0,
            reload_task: None,
            detail_task: None,
            event_task: None,
            subscriptions: Vec::new(),
            composer_visible: false,
            composer_method: "GET".to_string(),
            composer_url: None,
            composer_headers: None,
            composer_body: None,
            composer_response: None,
            composer_sending: false,
            tree_view_mode: false,
            tree_rows: Vec::new(),
            tree_expanded: std::collections::HashSet::new(),
            tree_load_generation: 0,
            tree_task: None,
            performance_visible: false,
            performance_stats: None,
            performance_task: None,
            performance_load_generation: 0,
            breakpoint_visible: false,
            breakpoint_rules: Vec::new(),
            breakpoint_url_input: None,
            breakpoint_method_input: None,
            throttle_visible: false,
            throttle_custom_input: None,
            rewrite_visible: false,
            rewrite_rules: Vec::new(),
            rewrite_name_input: None,
            rewrite_url_input: None,
            performance_anchor: MeasuredTarget::new(),
        };
        this.start_event_watch(events, cx);
        this.refresh_from_store(cx);
        this
    }

    pub(super) fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.search_input.is_none() {
            self.search_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("搜索 URL 关键词")));
        }
        if self.host_input.is_none() {
            self.host_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("Host 过滤")));
        }
        self.observe_inputs(cx);
    }

    pub(super) fn ensure_composer_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.composer_url.is_none() {
            self.composer_url = Some(
                cx.new(|cx| InputState::new(window, cx).placeholder("https://example.com/api")),
            );
        }
        if self.composer_headers.is_none() {
            self.composer_headers = Some(cx.new(|cx| {
                InputState::new(window, cx)
                    .multi_line(true)
                    .rows(4)
                    .placeholder("Content-Type: application/json\nAuthorization: Bearer token")
            }));
        }
        if self.composer_body.is_none() {
            self.composer_body = Some(cx.new(|cx| {
                InputState::new(window, cx)
                    .multi_line(true)
                    .rows(6)
                    .placeholder("{\"key\": \"value\"}")
            }));
        }
    }

    pub(super) fn ensure_throttle_input(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.throttle_custom_input.is_none() {
            self.throttle_custom_input =
                Some(cx.new(|cx| InputState::new(window, cx).placeholder("如 512")));
        }
    }

    pub(super) fn observe_inputs(&mut self, cx: &mut Context<Self>) {
        if !self.subscriptions.is_empty() {
            return;
        }

        let search = self.search_input.clone().expect("search input initialized");
        let sub = cx.observe(&search, |panel, search, cx| {
            panel.filter.search = search.read(cx).value().to_string();
            panel.offset = 0;
            panel.refresh_from_store(cx);
        });
        self.subscriptions.push(sub);

        let host = self.host_input.clone().expect("host input initialized");
        let sub = cx.observe(&host, |panel, host, cx| {
            panel.filter.host = host.read(cx).value().to_string();
            panel.offset = 0;
            panel.refresh_from_store(cx);
        });
        self.subscriptions.push(sub);
    }

    pub(super) fn start_event_watch(&mut self, events: AppEventBus, cx: &mut Context<Self>) {
        if self.event_task.is_some() {
            return;
        }

        self.event_task = Some(cx.spawn(async move |panel, async_cx| {
            let receiver = Arc::new(Mutex::new(events.subscribe()));
            loop {
                let rx = Arc::clone(&receiver);
                let events = async_cx
                    .background_executor()
                    .spawn(async move {
                        let mut events = Vec::new();
                        let receiver = rx.lock().ok()?;
                        let first = receiver.recv().ok()?;
                        events.push(first);
                        let drain_until = Instant::now() + Duration::from_millis(80);
                        while events.len() < 128 {
                            let remaining = drain_until.saturating_duration_since(Instant::now());
                            if remaining.is_zero() {
                                break;
                            }
                            match receiver.recv_timeout(remaining) {
                                Ok(event) => events.push(event),
                                Err(_) => break,
                            }
                        }
                        Some(events)
                    })
                    .await;
                let Some(events) = events else {
                    break;
                };
                let should_refresh = events.iter().any(|event| {
                    event.kind == AppEventKind::FeatureChanged
                        && event.source.as_ref() == manifest::PLUGIN_ID
                });
                if should_refresh {
                    if panel
                        .update(async_cx, |panel, cx| {
                            panel.sync_engine_state();
                            panel.refresh_from_store(cx);
                            cx.notify();
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }));
    }

    pub(super) fn sync_engine_state(&mut self) {
        self.setup_info = build_setup_info(&self.engine, &self.ca_manager, self.engine_port);
        self.engine_running = self.setup_info.is_running();
        self.engine_port = self.setup_info.port();
    }

    pub(super) fn start_proxy(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let port = if self.engine_port == 0 {
            DEFAULT_PROXY_PORT
        } else {
            self.engine_port
        };

        match self.engine.start(port) {
            Ok(()) => {
                let lan_ip = crate::net::detect_lan_ip();
                let message = match lan_ip.as_deref() {
                    Some(ip) if ip != "127.0.0.1" => {
                        format!("代理已启动：本机 127.0.0.1:{port}，手机 http://{ip}:{port}")
                    }
                    _ => {
                        format!("代理已启动: 127.0.0.1:{port}（未检测到局域网地址，手机无法接入）")
                    }
                };
                push_notification(window, cx, Toast::success(message));
            }
            Err(error) => {
                push_notification(
                    window,
                    cx,
                    Toast::new(ToastKind::Error, format!("启动代理失败: {error}")),
                );
            }
        }
        self.sync_engine_state();
        cx.notify();
    }

    pub(super) fn stop_proxy(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.engine.stop();
        push_notification(window, cx, Toast::info("代理已停止"));
        self.sync_engine_state();
        cx.notify();
    }

    pub(super) fn refresh_certificate_status(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match self.ca_manager.lock() {
            Ok(mut ca) => {
                ca.refresh_status();
                push_notification(
                    window,
                    cx,
                    Toast::info(format!("证书状态: {}", ca.status().label())),
                );
            }
            Err(error) => {
                push_notification(
                    window,
                    cx,
                    Toast::new(ToastKind::Error, format!("刷新证书状态失败: {error}")),
                );
            }
        }
        self.sync_engine_state();
        cx.notify();
    }

    pub(super) fn copy_text(
        &mut self,
        text: String,
        message: impl Into<gpui::SharedString>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        cx.write_to_clipboard(ClipboardItem::new_string(text));
        push_notification(window, cx, Toast::success(message));
        cx.notify();
    }

    pub(super) fn copy_lan_proxy(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let proxy = self.setup_info.lan_endpoint.http_proxy_url();
        self.copy_text(proxy, "已复制移动端代理地址", window, cx);
    }

    pub(super) fn copy_local_proxy(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let proxy = self.setup_info.local_endpoint.http_proxy_url();
        self.copy_text(proxy, "已复制本机代理地址", window, cx);
    }

    pub(super) fn copy_cert_path(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.copy_text(
            self.setup_info.mobile_cert_path.clone(),
            "已复制移动端证书路径",
            window,
            cx,
        );
    }

    pub(super) fn copy_cert_download_url(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.copy_text(
            self.setup_info.cert_download_url.clone(),
            "已复制手机证书下载地址",
            window,
            cx,
        );
    }

    pub(super) fn copy_install_command(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(command) = self.setup_info.install_command.clone() {
            self.copy_text(command, "已复制系统信任安装命令", window, cx);
        } else {
            push_notification(
                window,
                cx,
                Toast::warning("当前平台暂无自动安装命令，请手动导入证书"),
            );
            cx.notify();
        }
    }

    pub(super) fn open_certificate_dir(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let path = std::path::Path::new(&self.setup_info.ca_dir);
        match qingqi_platform::shell::open_directory(path) {
            Ok(()) => push_notification(window, cx, Toast::success("已打开证书目录")),
            Err(error) => push_notification(
                window,
                cx,
                Toast::new(ToastKind::Error, format!("打开证书目录失败: {error}")),
            ),
        }
        cx.notify();
    }

    pub(super) fn refresh_from_store(&mut self, cx: &mut Context<Self>) {
        self.loading = true;
        self.notice = None;
        self.load_generation = self.load_generation.wrapping_add(1);
        let generation = self.load_generation;
        let store = Arc::clone(&self.store);
        let filter = self.filter.clone();
        let offset = self.offset;

        self.reload_task = Some(cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let store = store
                        .lock()
                        .map_err(|_| anyhow::anyhow!("capture store lock poisoned"))?;
                    let rows = store.query(&filter, offset, PAGE_SIZE)?;
                    let exchanges = if filter.hide_static {
                        rows.into_iter().filter(|ex| filter.matches(ex)).collect()
                    } else {
                        rows
                    };
                    let total = store.count(&filter)?;
                    anyhow::Ok((exchanges, total))
                })
                .await;

            let _ = panel.update(async_cx, |panel, cx| {
                if panel.load_generation != generation {
                    return;
                }
                panel.loading = false;
                match result {
                    Ok((rows, total)) => {
                        // 保持详情选中状态：抓包时每条新请求都会触发刷新，
                        // 之前每次都清空选中，导致详情面板在流量中根本看不住。
                        let keep = panel
                            .selected_id
                            .filter(|id| rows.iter().any(|exchange| exchange.id == *id));
                        panel.selected_id = keep;
                        if keep.is_none() {
                            panel.selected_detail = None;
                        }
                        panel.exchanges = rows;
                        panel.total = total;
                    }
                    Err(error) => {
                        panel.exchanges.clear();
                        panel.total = 0;
                        panel.selected_id = None;
                        panel.selected_detail = None;
                        panel.notice = Some(format!("查询失败: {error}"));
                    }
                }
                cx.notify();
            });
        }));
    }

    pub(super) fn select_exchange(&mut self, id: i64, cx: &mut Context<Self>) {
        self.selected_id = Some(id);
        self.selected_detail = None;
        let store = Arc::clone(&self.store);
        self.detail_task = Some(cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let store = store
                        .lock()
                        .map_err(|_| anyhow::anyhow!("capture store lock poisoned"))?;
                    store.get_by_id(id)
                })
                .await;
            let _ = panel.update(async_cx, |panel, cx| {
                if panel.selected_id != Some(id) {
                    return;
                }
                match result {
                    Ok(detail) => panel.selected_detail = detail,
                    Err(error) => panel.notice = Some(format!("读取详情失败: {error}")),
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    pub(super) fn clear_all(&mut self, cx: &mut Context<Self>) {
        self.loading = true;
        self.notice = Some(String::from("正在清空抓包记录..."));
        let store = Arc::clone(&self.store);
        self.reload_task = Some(cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let store = store
                        .lock()
                        .map_err(|_| anyhow::anyhow!("capture store lock poisoned"))?;
                    store.clear()
                })
                .await;
            let _ = panel.update(async_cx, |panel, cx| {
                panel.loading = false;
                panel.notice = Some(match result {
                    Ok(_) => String::from("已清空所有抓包记录"),
                    Err(error) => format!("清空失败: {error}"),
                });
                panel.refresh_from_store(cx);
            });
        }));
        cx.notify();
    }

    pub(super) fn export_har(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let result = match self.store.lock() {
            Ok(store) => store.export_har(),
            Err(error) => Err(anyhow::anyhow!("获取存储锁失败: {error}")),
        };
        match result {
            Ok(json) => {
                self.copy_text(json, "HAR 已复制到剪贴板", window, cx);
            }
            Err(error) => {
                push_notification(
                    window,
                    cx,
                    Toast::new(ToastKind::Error, format!("导出 HAR 失败: {error}")),
                );
            }
        }
    }

    pub(super) fn copy_as_curl(
        &mut self,
        exchange: &CapturedExchange,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let mut cmd = format!("curl -X {} '{}'", exchange.method, exchange.url);
        let headers: Vec<(String, String)> =
            serde_json::from_str(&exchange.request_headers_json).unwrap_or_default();
        for (key, value) in &headers {
            if key.eq_ignore_ascii_case("host") {
                continue;
            }
            cmd.push_str(&format!(" -H '{key}: {value}'"));
        }
        if !exchange.request_body.is_empty() {
            cmd.push_str(&format!(
                " -d '{}'",
                exchange.request_body.replace('\'', r"'\''")
            ));
        }
        self.copy_text(cmd, "cURL 命令已复制到剪贴板", window, cx);
    }

    pub(super) fn set_composer_method(&mut self, method: String, cx: &mut Context<Self>) {
        self.composer_method = method;
        cx.notify();
    }
}
