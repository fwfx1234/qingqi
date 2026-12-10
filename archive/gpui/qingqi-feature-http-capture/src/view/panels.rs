//! 树视图、性能、断点、限速、重写面板的状态切换与筛选。

use gpui::{Context, Window};

use super::*;

impl CaptureView {
    /// 五个工具面板互斥：打开任何一个前先关掉其余。
    pub(super) fn close_all_panels(&mut self) {
        self.composer_visible = false;
        self.performance_visible = false;
        self.breakpoint_visible = false;
        self.throttle_visible = false;
        self.rewrite_visible = false;
    }

    pub(super) fn toggle_composer(&mut self, cx: &mut Context<Self>) {
        let opening = !self.composer_visible;
        self.close_all_panels();
        self.composer_visible = opening;
        if opening {
            self.composer_response = None;
        }
        cx.notify();
    }

    pub(super) fn toggle_tree_view(&mut self, cx: &mut Context<Self>) {
        self.tree_view_mode = !self.tree_view_mode;
        if self.tree_view_mode {
            self.load_tree_data(cx);
        }
        cx.notify();
    }

    pub(super) fn load_tree_data(&mut self, cx: &mut Context<Self>) {
        self.tree_load_generation = self.tree_load_generation.wrapping_add(1);
        let generation = self.tree_load_generation;
        let store = Arc::clone(&self.store);
        self.tree_task = Some(cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let store = store
                        .lock()
                        .map_err(|_| anyhow::anyhow!("capture store lock poisoned"))?;
                    let exchanges = store.get_all_exchanges()?;
                    let domains = session_tree::build_session_tree(&exchanges);
                    let rows = session_tree::flatten_tree(&domains);
                    anyhow::Ok(rows)
                })
                .await;
            let _ = panel.update(async_cx, |panel, cx| {
                if panel.tree_load_generation != generation {
                    return;
                }
                match result {
                    Ok(rows) => {
                        panel.tree_rows = rows;
                        panel.tree_expanded = panel
                            .tree_rows
                            .iter()
                            .filter(|r| r.is_domain)
                            .map(|r| r.node_id.clone())
                            .collect();
                    }
                    Err(_) => panel.tree_rows.clear(),
                }
                cx.notify();
            });
        }));
    }

    pub(super) fn toggle_tree_node(&mut self, node_id: String, cx: &mut Context<Self>) {
        if self.tree_expanded.contains(&node_id) {
            self.tree_expanded.remove(&node_id);
        } else {
            self.tree_expanded.insert(node_id);
        }
        cx.notify();
    }

    pub(super) fn toggle_performance(&mut self, cx: &mut Context<Self>) {
        let opening = !self.performance_visible;
        self.close_all_panels();
        self.performance_visible = opening;
        if opening && self.performance_stats.is_none() {
            self.load_performance_data(cx);
        }
        cx.notify();
    }

    pub(super) fn load_performance_data(&mut self, cx: &mut Context<Self>) {
        self.performance_load_generation = self.performance_load_generation.wrapping_add(1);
        let generation = self.performance_load_generation;
        let store = Arc::clone(&self.store);
        self.performance_task = Some(cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let store = store
                        .lock()
                        .map_err(|_| anyhow::anyhow!("capture store lock poisoned"))?;
                    let exchanges = store.get_all_exchanges()?;
                    let stats = performance::calculate_stats(&exchanges);
                    anyhow::Ok(stats)
                })
                .await;
            let _ = panel.update(async_cx, |panel, cx| {
                if panel.performance_load_generation != generation {
                    return;
                }
                match result {
                    Ok(stats) => panel.performance_stats = Some(stats),
                    Err(_) => panel.performance_stats = None,
                }
                cx.notify();
            });
        }));
    }

    pub(super) fn toggle_breakpoint_panel(&mut self, cx: &mut Context<Self>) {
        let opening = !self.breakpoint_visible;
        self.close_all_panels();
        self.breakpoint_visible = opening;
        if opening {
            self.sync_breakpoint_rules(cx);
        }
        cx.notify();
    }

    pub(super) fn sync_breakpoint_rules(&mut self, _cx: &mut Context<Self>) {
        if let Ok(mgr) = self.engine.breakpoint_manager().lock() {
            self.breakpoint_rules = mgr.list_rules().to_vec();
        }
    }

    pub(super) fn add_breakpoint_rule(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let id = format!(
            "bp-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
        );
        let rule = BreakpointRule::new(id, BreakpointPhase::BeforeRequest, "*");
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.add_rule(rule.clone());
        }
        self.breakpoint_rules.push(rule);
        push_notification(window, cx, Toast::info("已添加断点规则"));
        cx.notify();
    }

    pub(super) fn remove_breakpoint_rule(
        &mut self,
        id: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.remove_rule(&id);
        }
        self.breakpoint_rules.retain(|r| r.id != id);
        push_notification(window, cx, Toast::info("已移除断点规则"));
        cx.notify();
    }

    pub(super) fn toggle_breakpoint_rule_enabled(&mut self, id: String, cx: &mut Context<Self>) {
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.update_rule(&id, |r| r.enabled = !r.enabled);
        }
        if let Some(rule) = self.breakpoint_rules.iter_mut().find(|r| r.id == id) {
            rule.enabled = !rule.enabled;
        }
        cx.notify();
    }

    #[allow(dead_code)]
    pub(super) fn update_breakpoint_rule_pattern(
        &mut self,
        id: String,
        pattern: String,
        cx: &mut Context<Self>,
    ) {
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.update_rule(&id, |r| r.url_pattern.clone_from(&pattern));
        }
        if let Some(rule) = self.breakpoint_rules.iter_mut().find(|r| r.id == id) {
            rule.url_pattern = pattern;
        }
        cx.notify();
    }

    #[allow(dead_code)]
    pub(super) fn update_breakpoint_rule_method(
        &mut self,
        id: String,
        method: String,
        cx: &mut Context<Self>,
    ) {
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.update_rule(&id, |r| r.method.clone_from(&method));
        }
        if let Some(rule) = self.breakpoint_rules.iter_mut().find(|r| r.id == id) {
            rule.method = method;
        }
        cx.notify();
    }

    #[allow(dead_code)]
    pub(super) fn update_breakpoint_rule_phase(
        &mut self,
        id: String,
        phase: BreakpointPhase,
        cx: &mut Context<Self>,
    ) {
        if let Ok(mut mgr) = self.engine.breakpoint_manager().lock() {
            mgr.update_rule(&id, |r| r.phase = phase);
        }
        if let Some(rule) = self.breakpoint_rules.iter_mut().find(|r| r.id == id) {
            rule.phase = phase;
        }
        cx.notify();
    }

    pub(super) fn toggle_throttle_panel(&mut self, cx: &mut Context<Self>) {
        let opening = !self.throttle_visible;
        self.close_all_panels();
        self.throttle_visible = opening;
        if opening && let Some(input) = &self.throttle_custom_input {
            let kbps = self.engine.throttle_manager().config().custom_kbps;
            input.update(cx, |input, cx| input.reset_value(kbps.to_string(), cx));
        }
        cx.notify();
    }

    pub(super) fn set_throttle_preset(&mut self, preset: ThrottlePreset, cx: &mut Context<Self>) {
        self.engine.throttle_manager().set_preset(preset);
        cx.notify();
    }

    pub(super) fn set_custom_kbps_value(
        &mut self,
        kbps: u32,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.engine.throttle_manager().set_custom_kbps(kbps);
        self.engine
            .throttle_manager()
            .set_preset(ThrottlePreset::Custom);
        push_notification(
            window,
            cx,
            Toast::success(format!("已应用自定义限速 {kbps} Kbps")),
        );
        cx.notify();
    }

    pub(super) fn toggle_rewrite_panel(&mut self, cx: &mut Context<Self>) {
        let opening = !self.rewrite_visible;
        self.close_all_panels();
        self.rewrite_visible = opening;
        if opening {
            self.sync_rewrite_rules();
        }
        cx.notify();
    }

    pub(super) fn sync_rewrite_rules(&mut self) {
        // Rewrite rules are stored locally in the view since the engine
        // does not currently expose a rewrite_engine accessor.
    }

    pub(super) fn toggle_rewrite_rule_enabled(&mut self, id: String, cx: &mut Context<Self>) {
        if let Some(rule) = self.rewrite_rules.iter_mut().find(|r| r.id == id) {
            rule.enabled = !rule.enabled;
        }
        cx.notify();
    }

    pub(super) fn add_rewrite_rule(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let id = format!(
            "rw-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
        );
        let rule = RewriteRule {
            id: id.clone(),
            enabled: true,
            name: "新规则".to_string(),
            condition: crate::rewrite::RewriteCondition {
                url_pattern: "*".to_string(),
                method: String::new(),
            },
            actions: vec![crate::rewrite::RewriteAction {
                target: RewriteTarget::ResponseHeader,
                header_name: None,
                match_pattern: String::new(),
                replace_value: String::new(),
                is_regex: false,
            }],
        };
        self.rewrite_rules.push(rule);
        push_notification(window, cx, Toast::info("已添加改写规则"));
        cx.notify();
    }

    pub(super) fn remove_rewrite_rule(
        &mut self,
        id: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.rewrite_rules.retain(|r| r.id != id);
        push_notification(window, cx, Toast::info("已移除改写规则"));
        cx.notify();
    }

    pub(super) fn send_composer_request(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.ensure_composer_inputs(window, cx);
        let url = self
            .composer_url
            .as_ref()
            .map(|s| s.read(cx).value().to_string())
            .unwrap_or_default();
        if url.is_empty() {
            self.notice = Some(String::from("请输入请求 URL"));
            cx.notify();
            return;
        }
        let headers_raw = self
            .composer_headers
            .as_ref()
            .map(|s| s.read(cx).value().to_string())
            .unwrap_or_default();
        let mut headers = Vec::new();
        for line in headers_raw.lines() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            if let Some((key, value)) = line.split_once(':') {
                headers.push((key.trim().to_string(), value.trim().to_string()));
            }
        }
        let body = self
            .composer_body
            .as_ref()
            .map(|s| s.read(cx).value().to_string())
            .unwrap_or_default();
        let request = ComposedRequest {
            method: self.composer_method.clone(),
            url,
            headers,
            body,
        };
        let engine = Arc::clone(&self.engine);
        self.composer_sending = true;
        self.notice = Some(String::from("正在发送请求..."));
        cx.notify();
        cx.spawn(async move |panel, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    engine
                        .composer()
                        .lock()
                        .map_err(|_| anyhow::anyhow!("composer lock poisoned"))?
                        .send_request(&request)
                        .map_err(|e| e.context("发送请求失败"))
                })
                .await;
            let _ = panel.update(async_cx, |panel, cx| {
                panel.composer_sending = false;
                match result {
                    Ok(response) => {
                        panel.composer_response = Some(response);
                        panel.notice = Some(String::from("请求已完成"));
                    }
                    Err(error) => {
                        panel.composer_response = None;
                        panel.notice = Some(format!("请求失败: {error}"));
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn toggle_method_filter(&mut self, method: &str, cx: &mut Context<Self>) {
        if self.filter.method == method {
            self.filter.method.clear();
        } else {
            self.filter.method = method.to_string();
        }
        self.offset = 0;
        self.refresh_from_store(cx);
    }

    pub(super) fn toggle_error_only(&mut self, cx: &mut Context<Self>) {
        self.filter.error_only = !self.filter.error_only;
        self.offset = 0;
        self.refresh_from_store(cx);
    }

    pub(super) fn toggle_https_only(&mut self, cx: &mut Context<Self>) {
        self.filter.https_only = !self.filter.https_only;
        self.offset = 0;
        self.refresh_from_store(cx);
    }

    pub(super) fn toggle_hide_static(&mut self, cx: &mut Context<Self>) {
        self.filter.hide_static = !self.filter.hide_static;
        self.offset = 0;
        self.refresh_from_store(cx);
    }

    pub(super) fn set_detail_tab(&mut self, tab: DetailTab, cx: &mut Context<Self>) {
        self.detail_tab = tab;
        cx.notify();
    }

    pub(super) fn reset_filters(&mut self, cx: &mut Context<Self>) {
        self.filter = FilterState::default();
        if let Some(search_input) = self.search_input.as_ref() {
            search_input.update(cx, |input, cx| input.reset_value("", cx));
        }
        if let Some(host_input) = self.host_input.as_ref() {
            host_input.update(cx, |input, cx| input.reset_value("", cx));
        }
        self.offset = 0;
        self.refresh_from_store(cx);
    }

    pub(super) fn next_page(&mut self, cx: &mut Context<Self>) {
        if self.offset + PAGE_SIZE < self.total {
            self.offset += PAGE_SIZE;
            self.refresh_from_store(cx);
        }
    }

    pub(super) fn prev_page(&mut self, cx: &mut Context<Self>) {
        if self.offset > 0 {
            self.offset = (self.offset - PAGE_SIZE).max(0);
            self.refresh_from_store(cx);
        }
    }
}
