use super::ApiDebuggerView;
use super::components::collection_tree::build_tree_items;
use super::types::{request_at, request_at_mut};
use crate::service::{ApiRequest, BodyMode, HttpMethod};
use gpui::{App, Context, Window};
use std::time::Instant;

impl ApiDebuggerView {
    pub(crate) fn placeholder_request() -> ApiRequest {
        ApiRequest {
            node_id: String::new(),
            title: String::from("新请求"),
            method: HttpMethod::Get,
            path: String::from("/"),
            params: Vec::new(),
            path_rows: Vec::new(),
            body: String::new(),
            body_mode: BodyMode::None,
            body_payloads: Default::default(),
            editor_tab: String::from("params"),
            headers: Vec::new(),
            cookies: Vec::new(),
            auth: Vec::new(),
            pre_ops: String::new(),
            post_ops: String::new(),
            scenarios: Vec::new(),
        }
    }

    pub(crate) fn placeholder_environment() -> crate::service::ApiEnvironment {
        crate::service::ApiEnvironment {
            name: String::from("默认环境"),
            badge: String::from("默"),
            color: 0x3E7C74,
            base_url: String::from("http://127.0.0.1:8000"),
            variables: Vec::new(),
            headers: Vec::new(),
        }
    }

    pub(crate) fn ensure_renderable_workspace(&mut self) {
        if self.groups.is_empty() || self.groups.iter().all(|group| group.is_empty()) {
            self.groups = vec![crate::service::ApiGroup {
                id: None,
                name: String::from("集合"),
                folders: Vec::new(),
                requests: vec![Self::placeholder_request()],
            }];
            self.selected_request = 0;
            self.selected_scenario = None;
        } else {
            let request_count: usize = self
                .groups
                .iter()
                .map(|group| group.total_request_count())
                .sum();
            if self.selected_request >= request_count {
                self.selected_request = 0;
                self.selected_scenario = None;
            }
            if let Some(scenario_index) = self.selected_scenario {
                let valid = request_at(&self.groups, self.selected_request)
                    .and_then(|request| request.scenarios.get(scenario_index))
                    .is_some();
                if !valid {
                    self.selected_scenario = None;
                }
            }
        }

        if self.environments.is_empty() {
            self.environments = vec![Self::placeholder_environment()];
        }
        self.selected_environment = self
            .selected_environment
            .min(self.environments.len().saturating_sub(1));
    }

    pub(crate) fn sync_service_updates(&mut self, cx: &mut App) {
        let had_pending_groups = self.service.take_pending_groups();
        let had_pending_environments = self.service.take_pending_environments();

        if let Some(groups) = had_pending_groups {
            let apply_started = Instant::now();
            tracing::info!(
                target: "qingqi::api_debugger::events",
                group_count = groups.len(),
                step = "pending_groups_apply_started",
                "API 调试器：开始应用集合树状态"
            );
            self.groups = groups;
            self.ensure_renderable_workspace();
            // 首次回填：编辑区仍是占位请求，等这一帧结束后再刷新输入框，
            // 之后的更新（重命名/新建/发送）不再覆盖用户正在编辑的内容。
            if !self.initial_inputs_loaded {
                self.pending_input_reload = true;
            }
            let build_started = Instant::now();
            let items = build_tree_items(&self.groups, &mut 0, &self.collapsed_nodes.borrow());
            let item_count = items.len();
            tracing::info!(
                target: "qingqi::api_debugger::events",
                item_count,
                step_duration_ms = build_started.elapsed().as_millis(),
                total_duration_ms = apply_started.elapsed().as_millis(),
                step = "tree_items_build_completed",
                "API 调试器：集合树元素构建完成"
            );
            let saved_ix = self.tree_state.read(cx).selected_index();
            let tree_update_started = Instant::now();
            self.tree_state.update(cx, |tree, cx| {
                tree.set_items(items, cx);
                tree.set_selected_index(saved_ix, cx);
            });
            tracing::info!(
                target: "qingqi::api_debugger::events",
                item_count,
                step_duration_ms = tree_update_started.elapsed().as_millis(),
                total_duration_ms = apply_started.elapsed().as_millis(),
                step = "pending_groups_apply_completed",
                "API 调试器：集合树状态应用完成"
            );
        }

        if let Some(environments) = had_pending_environments {
            self.environments = environments;
            self.ensure_renderable_workspace();
        }

        if let Some(response) = self.service.take_pending_response() {
            let assertion_summary = if !response.assertion_results.is_empty() {
                let passed = response
                    .assertion_results
                    .iter()
                    .filter(|(_, p)| *p)
                    .count();
                let total = response.assertion_results.len();
                format!(" · 断言 {passed}/{total} 通过")
            } else {
                String::new()
            };
            self.notice = format!("响应已更新 · {}{assertion_summary}", response.status_line);
            self.response = response;
            if self.response_tab == crate::service::ResponseTab::History {
                self.refresh_history();
            }
        }
        if let Some(error) = self.service.take_pending_error() {
            self.notice = format!("请求失败: {error}");
        }
        if let Some(notice) = self.service.take_pending_notice() {
            self.notice = notice;
        }
    }

    pub(crate) fn selected_base_request(&self) -> &ApiRequest {
        request_at(&self.groups, self.selected_request).expect("request should exist")
    }

    pub fn selected_request(&self) -> &ApiRequest {
        let request = self.selected_base_request();
        if let Some(scenario_index) = self.selected_scenario {
            if let Some(scenario_request) = request
                .scenarios
                .get(scenario_index)
                .and_then(|scenario| scenario.request.as_deref())
            {
                return scenario_request;
            }
        }
        request
    }

    pub(crate) fn selected_request_mut(&mut self) -> &mut ApiRequest {
        let request =
            request_at_mut(&mut self.groups, self.selected_request).expect("request should exist");
        if let Some(scenario_index) = self.selected_scenario {
            let base_request = request.clone();
            let scenario = request
                .scenarios
                .get_mut(scenario_index)
                .expect("scenario should exist");
            if scenario.request.is_none() {
                let mut scenario_request = base_request;
                scenario_request.node_id = scenario.node_id.clone();
                scenario_request.title = scenario.name.clone();
                scenario_request.scenarios.clear();
                scenario.request = Some(Box::new(scenario_request));
            }
            return scenario
                .request
                .as_deref_mut()
                .expect("scenario request should exist");
        }
        request
    }

    pub(crate) fn select_request(&mut self, index: usize, window: &mut Window, cx: &mut App) {
        self.sync_models(cx);
        self.selected_request = index;
        self.selected_scenario = None;
        self.reload_request_inputs(window, cx);
        self.notice = format!("已切换到 {}", self.selected_request().title);
    }

    pub(crate) fn select_scenario(
        &mut self,
        request_index: usize,
        scenario_index: usize,
        window: &mut Window,
        cx: &mut App,
    ) {
        self.sync_models(cx);
        self.selected_request = request_index;
        self.selected_scenario = Some(scenario_index);
        self.reload_request_inputs(window, cx);
        self.notice = format!("已切换到场景 {}", self.selected_request().title);
    }

    pub(crate) fn sync_models(&mut self, cx: &App) {
        let body = self.body_input.read(cx).value().to_string();
        let body_urlencoded = self.body_urlencoded_kv.to_rows(cx);
        let body_form_data = self.body_form_data_kv.to_rows(cx);
        let headers = self.headers_kv.to_rows(cx);
        let cookies = self.cookies_kv.to_rows(cx);
        let auth = self.auth_rows(cx);
        let pre_ops = self.pre_ops_input.read(cx).value().to_string();
        let post_ops = self.post_ops_input.read(cx).value().to_string();
        let body_mode = self.body_mode;
        let editor_tab = self.editor_tab.as_str().to_string();

        {
            let request = self.selected_request_mut();
            if let Some(raw) = request.body_payloads.raw_mut(body_mode) {
                *raw = body;
            }
            request.body_payloads.urlencoded = body_urlencoded;
            request.body_payloads.form_data = body_form_data;
            request.body_mode = body_mode;
            request.body = request.active_body_text();
            request.editor_tab = editor_tab;
            request.headers = headers;
            request.cookies = cookies;
            request.auth = auth;
            request.pre_ops = pre_ops;
            request.post_ops = post_ops;
        }

        let env_name = self.env_name_input.read(cx).value().to_string();
        let env_base_url = self.env_base_url_input.read(cx).value().to_string();
        let env_variables =
            super::types::parse_rows(&self.env_variables_input.read(cx).value().to_string());
        let env_headers =
            super::types::parse_rows(&self.env_headers_input.read(cx).value().to_string());

        {
            let environment = self.selected_environment_mut();
            environment.name = env_name;
            environment.base_url = env_base_url;
            environment.variables = env_variables;
            environment.headers = env_headers;
        }
    }

    pub(crate) fn reload_request_inputs(&mut self, window: &mut Window, cx: &mut App) {
        let mut request = self.selected_request().clone();
        request.ensure_body_payloads();
        self.body_mode = request.body_mode;
        self.editor_tab = crate::service::EditorTab::from_db(&request.editor_tab);
        let display_url = crate::service::compose_request_url(&request.path, &request.params);
        self.path_input.update(cx, |input, input_cx| {
            input.reset_value(display_url, input_cx)
        });
        self.params_kv.set_rows(window, cx, &request.params);
        self.path_kv.set_rows(window, cx, &request.path_rows);
        let active_body = request.body_payloads.raw(request.body_mode).to_string();
        self.body_input.update(cx, |input, input_cx| {
            input.reset_value(active_body, input_cx)
        });
        self.body_urlencoded_kv
            .set_rows(window, cx, &request.body_payloads.urlencoded);
        self.body_form_data_kv
            .set_rows(window, cx, &request.body_payloads.form_data);
        self.headers_kv.set_rows(window, cx, &request.headers);
        self.cookies_kv.set_rows(window, cx, &request.cookies);
        self.load_auth_form(cx, &request.auth);
        self.pre_ops_input.update(cx, |input, input_cx| {
            input.reset_value(request.pre_ops.clone(), input_cx)
        });
        self.post_ops_input.update(cx, |input, input_cx| {
            input.reset_value(request.post_ops.clone(), input_cx)
        });
    }

    #[allow(dead_code)]
    pub(crate) fn sync_url_from_input(&mut self, window: &mut Window, cx: &mut App) {
        let raw = self.path_input.read(cx).value().to_string();
        let (base, parsed_query) = crate::service::split_request_url(&raw);
        let query_rows =
            crate::service::merge_url_query_rows(&self.params_kv.to_rows(cx), parsed_query);
        let path_names = crate::service::extract_path_parameter_names(&base);
        let path_rows =
            crate::service::merge_path_parameter_rows(&self.path_kv.to_rows(cx), &path_names);
        {
            let request = self.selected_request_mut();
            request.path = base;
            request.params = query_rows.clone();
            request.path_rows = path_rows.clone();
        }
        self.params_kv.update_row_values(&query_rows, cx);
        self.params_kv.adjust_row_count(window, cx, &query_rows);
        self.path_kv.update_row_values(&path_rows, cx);
        self.path_kv.adjust_row_count(window, cx, &path_rows);
        self.persist_workspace();
    }

    pub(crate) fn sync_url_from_parameter_table(&mut self, cx: &mut App) {
        let raw = self.path_input.read(cx).value().to_string();
        let (base, _) = crate::service::split_request_url(&raw);
        let params = self.params_kv.to_rows(cx);
        let value = crate::service::compose_request_url(&base, &params);
        {
            let request = self.selected_request_mut();
            request.params = params;
        }
        self.path_input
            .update(cx, |input, input_cx| input.reset_value(value, input_cx));
        self.persist_workspace();
    }

    pub(crate) fn set_method(&mut self, method: HttpMethod, cx: &mut Context<Self>) {
        self.sync_models(cx);
        let request = self.selected_request_mut();
        request.method = method;
        self.notice = format!("请求方法已切换为 {}", request.method.label());
        self.persist_workspace();
        cx.notify();
    }

    pub(crate) fn send_request(&mut self, cx: &mut App) {
        self.sync_models(cx);
        self.persist_workspace();
        let request = self.selected_request().clone();
        let environment = self.selected_environment().clone();
        let pre_ops = request.pre_ops.clone();
        let post_ops = request.post_ops.clone();
        match self
            .service
            .send_request(environment, request, &pre_ops, &post_ops)
        {
            Ok(()) => self.notice = String::from("请求发送中..."),
            Err(error) => self.notice = format!("发送失败: {error}"),
        }
    }

    pub(crate) fn cancel_request(&mut self, _cx: &App) {
        self.service.cancel_request();
        self.notice = String::from("请求已取消");
    }

    pub(crate) fn persist_endpoint_if_needed(&self) {
        if self.groups.is_empty() {
            return;
        }
        let request = self.selected_request();
        if request.node_id.is_empty() {
            return;
        }
        let method_label = request.method.label().to_string();
        if let Err(error) = self.service.persist_endpoint_snapshot(
            &request.title,
            &method_label,
            &request.path,
            request,
        ) {
            tracing::warn!("持久化端点失败: {error}");
        }
    }

    pub(crate) fn current_node_id(&self) -> &str {
        self.selected_request().node_id.as_str()
    }

    pub(crate) fn persist_workspace(&mut self) {
        self.persist_endpoint_if_needed();
    }
}
