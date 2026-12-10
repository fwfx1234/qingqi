use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc::{Receiver, Sender, channel},
    },
    thread,
    time::Instant,
};

use anyhow::{Result, anyhow, bail};
use uuid::Uuid;

use crate::{
    data_source::ApiDebuggerDataSource,
    model::{ApiVariable, CollectionNode, NodeKind, RequestSnapshot, VariableScope},
    script_service,
    store::ApiWorkspace,
};
#[cfg(not(test))]
use qingqi_plugin::dict_store::PluginDictStore;
use qingqi_plugin::{database::DatabaseService, log_error, storage::AppPaths};

// Re-export model types for backward compatibility
pub use crate::model::{
    ApiEnvironment, ApiGroup, ApiRequest, ApiScenario, AuthType, BodyMode, EnvHeader, EnvVariable,
    EnvironmentFull, HttpHistory, HttpMethod, KeyValueRow, RequestBody,
};

// ── 子模块（按职责拆分，禁止反向依赖）──
mod collection;
mod env;
mod http;
mod kv;
mod payload;
mod url_build;

#[cfg(test)]
mod tests;

// 对外 API：保持原 `crate::service::*` 路径可用，调用点零改动。
pub use self::http::code_snippet;
pub use self::payload::detect_body_mode;
pub use self::url_build::{
    compose_request_url, extract_path_parameter_names, merge_path_parameter_rows,
    merge_url_query_rows, split_request_url,
};

// crate 内部共享的领域辅助函数。
pub(crate) use self::collection::{build_groups_from_nodes, request_to_snapshot};
pub(crate) use self::env::{default_environments, env_full_to_ui, env_ui_to_full};
pub(crate) use self::http::perform_request;
pub(crate) use self::kv::{
    base64_decode, base64_encode, extract_auth_type, extract_auth_value, format_auth,
    format_kv_rows, parse_kv_lines, parse_kv_text,
};
pub(crate) use self::payload::{
    MULTIPART_BOUNDARY, build_curl_preview, build_form_urlencoded_body, build_multipart_body,
    build_request_dump, default_content_type, is_binary_response_content_type, prettify_body,
    substitute_vars,
};
pub(crate) use self::url_build::{
    append_query_params, build_final_url, request_path_with_segments,
};

#[cfg(not(test))]
const UI_PREFS_NAMESPACE: &str = "api_debugger.ui";
#[cfg(not(test))]
const PREF_REQUEST_PANEL_RATIO: &str = "request_panel_ratio";
#[cfg(not(test))]
const PREF_RESPONSE_TAB: &str = "response_tab";

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
pub struct EnvironmentExport {
    pub version: u8,
    pub environments: Vec<ApiEnvironment>,
}

// ── UI-specific enums (not persisted) ──

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EditorTab {
    Params,
    Path,
    Body,
    Headers,
    Cookies,
    Auth,
    PreOps,
    PostOps,
}

impl EditorTab {
    pub fn label(&self) -> &'static str {
        // 设计稿 05：Tab 用中文五页签（参数 / 请求头 / 请求体 / 鉴权 / 脚本）。
        // 路径参数、Cookies、后置脚本收在「更多」里，功能不删除。
        match self {
            Self::Params => "参数",
            Self::Path => "路径参数",
            Self::Body => "请求体",
            Self::Headers => "请求头",
            Self::Cookies => "Cookies",
            Self::Auth => "鉴权",
            Self::PreOps => "脚本",
            Self::PostOps => "后置脚本",
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Params => "params",
            Self::Path => "path",
            Self::Body => "body",
            Self::Headers => "headers",
            Self::Cookies => "cookies",
            Self::Auth => "auth",
            Self::PreOps => "pre_ops",
            Self::PostOps => "post_ops",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "path" => Self::Path,
            "body" => Self::Body,
            "headers" => Self::Headers,
            "cookies" => Self::Cookies,
            "auth" => Self::Auth,
            "pre_ops" => Self::PreOps,
            "post_ops" => Self::PostOps,
            _ => Self::Params,
        }
    }
}

pub fn editor_tab_index(tab: EditorTab) -> i64 {
    match tab {
        EditorTab::Params => 0,
        EditorTab::Path => 1,
        EditorTab::Body => 2,
        EditorTab::Headers => 3,
        EditorTab::Cookies => 4,
        EditorTab::Auth => 5,
        EditorTab::PreOps => 6,
        EditorTab::PostOps => 7,
    }
}

pub fn index_to_editor_tab(index: i64) -> Option<EditorTab> {
    match index {
        0 => Some(EditorTab::Params),
        1 => Some(EditorTab::Path),
        2 => Some(EditorTab::Body),
        3 => Some(EditorTab::Headers),
        4 => Some(EditorTab::Cookies),
        5 => Some(EditorTab::Auth),
        6 => Some(EditorTab::PreOps),
        7 => Some(EditorTab::PostOps),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ResponseTab {
    Body,
    Cookies,
    Headers,
    Request,
    Curl,
    Logs,
    History,
    Code,
}

impl ResponseTab {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Body => "Body",
            Self::Cookies => "Cookies",
            Self::Headers => "Headers",
            Self::Request => "Request",
            Self::Curl => "cURL",
            Self::Logs => "日志",
            Self::History => "历史",
            Self::Code => "代码",
        }
    }

    pub fn all() -> [Self; 8] {
        [
            Self::Body,
            Self::Cookies,
            Self::Headers,
            Self::Request,
            Self::Curl,
            Self::Logs,
            Self::History,
            Self::Code,
        ]
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Body => "body",
            Self::Cookies => "cookies",
            Self::Headers => "headers",
            Self::Request => "request",
            Self::Curl => "curl",
            Self::Logs => "logs",
            Self::History => "history",
            Self::Code => "code",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "cookies" => Self::Cookies,
            "headers" => Self::Headers,
            "request" => Self::Request,
            "curl" => Self::Curl,
            "logs" => Self::Logs,
            "history" => Self::History,
            "code" => Self::Code,
            _ => Self::Body,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EnvDetailTab {
    Variables,
    Headers,
}

impl EnvDetailTab {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Variables => "变量",
            Self::Headers => "公共 Headers",
        }
    }
}

#[derive(Clone, Debug)]
pub struct ApiResponse {
    pub status_line: String,
    pub status_code: u16,
    pub duration_ms: u128,
    pub size_bytes: usize,
    pub body: String,
    pub headers: String,
    /// `Set-Cookie` response headers, one per line (empty when none).
    pub cookies: String,
    /// Raw `Content-Type` of the response (used to flag binary/image bodies).
    pub content_type: String,
    pub request_dump: String,
    pub curl: String,
    pub logs: Vec<String>,
    pub assertion_results: Vec<(String, bool)>,
    /// Raw response bytes for binary responses (images, PDFs, etc.).
    /// When `Some`, `body` is a lossy UTF-8 preview and `body_bytes` holds the
    /// original data for accurate save / image preview.
    pub body_bytes: Option<Vec<u8>>,
}

#[derive(Clone, Debug)]
struct ApiServiceState {
    in_flight: bool,
    pending_response: Option<ApiResponse>,
    pending_error: Option<String>,
    pending_notice: Option<String>,
    pending_groups: Option<Vec<ApiGroup>>,
    pending_environments: Option<Vec<ApiEnvironment>>,
}

pub struct ApiService {
    /// Monotonic request generation. Each send claims the next value; a cancel
    /// (or a superseding send) advances it so the in-flight worker discards its
    /// result instead of clobbering newer state.
    generation: AtomicU64,
    /// Monotonic revision counter for tracking data changes.
    revision: AtomicU64,
    state: Mutex<ApiServiceState>,
    update_subscribers: Mutex<Vec<Sender<()>>>,
    data_source: ApiDebuggerDataSource,
    #[cfg(not(test))]
    preferences: PluginDictStore,
}

impl ApiService {
    pub fn new(database: Arc<DatabaseService>, paths: AppPaths) -> anyhow::Result<Self> {
        let _ = paths;
        #[cfg(not(test))]
        let preferences =
            PluginDictStore::for_database(database.as_ref().clone(), "plugin-dict.db");
        let data_source = ApiDebuggerDataSource::open(database, "api_debugger/main")
            .map_err(|error| anyhow::anyhow!("无法打开 API 调试器数据库: {error}"))?;
        Ok(Self {
            generation: AtomicU64::new(0),
            revision: AtomicU64::new(0),
            state: Mutex::new(ApiServiceState {
                in_flight: false,
                pending_response: None,
                pending_error: None,
                pending_notice: None,
                pending_groups: None,
                pending_environments: None,
            }),
            update_subscribers: Mutex::new(Vec::new()),
            data_source,
            #[cfg(not(test))]
            preferences,
        })
    }

    /// Returns the current revision counter value.
    pub fn revision(&self) -> u64 {
        self.revision.load(Ordering::SeqCst)
    }

    pub fn load_request_panel_ratio(&self) -> f32 {
        #[cfg(test)]
        return 0.4;
        #[cfg(not(test))]
        self.preferences
            .get_u64(UI_PREFS_NAMESPACE, PREF_REQUEST_PANEL_RATIO)
            .ok()
            .flatten()
            .map(|value| (value.clamp(2000, 8000) as f32) / 10_000.0)
            .unwrap_or(0.4)
    }

    pub fn save_request_panel_ratio(&self, ratio: f32) {
        #[cfg(test)]
        let _ = ratio;
        #[cfg(not(test))]
        {
            let value = (ratio.clamp(0.2, 0.8) * 10_000.0).round() as u64;
            if let Err(error) =
                self.preferences
                    .set_u64(UI_PREFS_NAMESPACE, PREF_REQUEST_PANEL_RATIO, value)
            {
                tracing::warn!("保存 API 调试器分栏比例失败: {error}");
            }
        }
    }

    pub fn load_response_tab(&self) -> ResponseTab {
        #[cfg(test)]
        return ResponseTab::Body;
        #[cfg(not(test))]
        self.preferences
            .get_string(UI_PREFS_NAMESPACE, PREF_RESPONSE_TAB)
            .ok()
            .flatten()
            .map(|value| ResponseTab::from_db(&value))
            .unwrap_or(ResponseTab::Body)
    }

    pub fn save_response_tab(&self, tab: ResponseTab) {
        #[cfg(test)]
        let _ = tab;
        #[cfg(not(test))]
        {
            if let Err(error) =
                self.preferences
                    .set_string(UI_PREFS_NAMESPACE, PREF_RESPONSE_TAB, tab.as_str())
            {
                tracing::warn!("保存 API 调试器响应标签失败: {error}");
            }
        }
    }

    pub fn subscribe_updates(&self) -> Receiver<()> {
        let (sender, receiver) = channel();
        if let Ok(mut subscribers) = self.update_subscribers.lock() {
            subscribers.push(sender);
        }
        receiver
    }

    fn notify_updated(&self) {
        if let Ok(mut subscribers) = self.update_subscribers.lock() {
            subscribers.retain(|subscriber| subscriber.send(()).is_ok());
        }
    }

    pub fn is_in_flight(&self) -> bool {
        self.state
            .lock()
            .map(|state| state.in_flight)
            .unwrap_or(false)
    }

    pub fn cancel_request(&self) {
        // Invalidate the in-flight request so its result is discarded, and
        // unlock the UI immediately. A blocking request already sent cannot be
        // aborted mid-flight, so the server may still process it — we only stop
        // waiting for / applying the response.
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut state) = self.state.lock() {
            state.in_flight = false;
            state.pending_notice = Some(String::from("请求已取消"));
        }
        self.notify_updated();
    }

    pub fn take_pending_response(&self) -> Option<ApiResponse> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.pending_response.take())
    }

    pub fn take_pending_error(&self) -> Option<String> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.pending_error.take())
    }

    pub fn take_pending_notice(&self) -> Option<String> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.pending_notice.take())
    }

    pub fn take_pending_groups(&self) -> Option<Vec<ApiGroup>> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.pending_groups.take())
    }

    pub fn take_pending_environments(&self) -> Option<Vec<ApiEnvironment>> {
        self.state
            .lock()
            .ok()
            .and_then(|mut state| state.pending_environments.take())
    }

    fn reload_workspace_with_notice(&self, notice: String) {
        let groups = self.build_collection_tree().unwrap_or_default();
        let environments = self.list_environments_ui();
        if let Ok(mut state) = self.state.lock() {
            state.pending_groups = Some(groups);
            state.pending_environments = Some(environments);
            state.pending_notice = Some(notice);
        }
        self.notify_updated();
    }

    fn publish_notice(&self, notice: String) {
        if let Ok(mut state) = self.state.lock() {
            state.pending_notice = Some(notice);
        }
        self.notify_updated();
    }

    pub fn load_workspace(&self) -> Result<ApiWorkspace> {
        let groups = self.build_collection_tree()?;
        let environments = self.list_environments_ui();
        Ok(ApiWorkspace::new(groups, environments))
    }

    /// 在工作线程加载工作区，结果经 `pending_*` 交给视图。
    ///
    /// 插件的首帧渲染不再直接读库：数据库慢或被别的实例占用时，读库会阻塞
    /// 主线程，窗口永远画不出来（表现为「点了没反应」）。这里把读库挪到
    /// 后台，窗口先出现，数据随后填充。
    pub fn load_workspace_async(self: &Arc<Self>) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.load_workspace() {
            Ok(workspace) => {
                if let Ok(mut state) = service.state.lock() {
                    state.pending_groups = Some(workspace.groups);
                    state.pending_environments = Some(workspace.environments);
                    state.pending_notice = Some(String::from("已加载 API 调试器"));
                }
                service.notify_updated();
            }
            Err(error) => service.publish_notice(format!("工作区加载失败: {error}")),
        });
    }

    pub fn list_environments_ui(&self) -> Vec<ApiEnvironment> {
        match self.data_source.list_environments() {
            Ok(envs_full) if !envs_full.is_empty() => {
                envs_full.iter().map(env_full_to_ui).collect()
            }
            _ => default_environments(),
        }
    }

    pub fn list_global_variables(&self) -> Vec<KeyValueRow> {
        self.data_source
            .list_variables(VariableScope::Global, "")
            .unwrap_or_default()
            .into_iter()
            .map(|variable| KeyValueRow::new(variable.var_key, variable.var_value))
            .collect()
    }

    pub fn save_global_variables(&self, rows: &[KeyValueRow]) -> Result<()> {
        let desired = rows
            .iter()
            .filter_map(|row| {
                let key = row.key.trim();
                (!key.is_empty()).then(|| (key.to_string(), row.value.clone()))
            })
            .collect::<HashMap<_, _>>();

        for (key, value) in &desired {
            self.data_source
                .upsert_variable(VariableScope::Global, "", key, value)?;
        }
        for variable in self.data_source.list_variables(VariableScope::Global, "")? {
            if !desired.contains_key(&variable.var_key) {
                self.data_source
                    .delete_variable(VariableScope::Global, "", &variable.var_key)?;
            }
        }
        Ok(())
    }

    pub fn save_global_variables_async(self: &Arc<Self>, rows: Vec<KeyValueRow>) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.save_global_variables(&rows) {
            Ok(()) => service.publish_notice(String::from("已保存全局变量")),
            Err(error) => service.publish_notice(format!("保存全局变量失败: {error}")),
        });
    }

    pub fn export_environments_json(&self) -> Result<String> {
        let export = EnvironmentExport {
            version: 1,
            environments: self.list_environments_ui(),
        };
        Ok(serde_json::to_string_pretty(&export)?)
    }

    pub fn import_environments_json(&self, content: &str) -> Result<usize> {
        let environments: Vec<ApiEnvironment> =
            if let Ok(export) = serde_json::from_str::<EnvironmentExport>(content) {
                export.environments
            } else {
                serde_json::from_str(content)?
            };
        if environments.is_empty() {
            bail!("导入文件中没有环境");
        }
        let envs_full = environments
            .iter()
            .enumerate()
            .map(|(index, env)| {
                let suffix = Uuid::new_v4().simple();
                env_ui_to_full(env, &format!("env-import-{index}-{suffix}"))
            })
            .collect::<Vec<_>>();
        self.data_source.save_environments_full(&envs_full)?;
        Ok(environments.len())
    }

    pub fn persist_endpoint_snapshot(
        &self,
        title: &str,
        method: &str,
        url: &str,
        request: &ApiRequest,
    ) -> Result<()> {
        let snapshot = request_to_snapshot(method, url, request);
        // Prefer the stable node_id so endpoints that share a title don't clobber
        // each other; fall back to title matching only for legacy requests that
        // have not been assigned a node_id yet.
        if !request.node_id.is_empty() {
            self.data_source.update_collection_node(
                &request.node_id,
                title,
                method,
                url,
                &snapshot,
            )?;
            return Ok(());
        }
        let nodes = self.data_source.list_collection_nodes()?;
        if let Some(node) = nodes
            .iter()
            .find(|n| n.name == title && n.kind == NodeKind::Endpoint)
        {
            self.data_source
                .update_collection_node(&node.id, title, method, url, &snapshot)?;
        }
        Ok(())
    }

    fn build_collection_tree(&self) -> Result<Vec<ApiGroup>> {
        let nodes = self.data_source.list_collection_nodes()?;
        Ok(build_groups_from_nodes(&nodes))
    }

    pub fn save_workspace(
        &self,
        _groups: &[ApiGroup],
        environments: &[ApiEnvironment],
    ) -> Result<()> {
        let envs_full: Vec<EnvironmentFull> = environments
            .iter()
            .enumerate()
            .map(|(i, env)| env_ui_to_full(env, &format!("env-{i}")))
            .collect();
        self.data_source.save_environments_full(&envs_full)?;
        Ok(())
    }

    pub fn save_workspace_async(self: &Arc<Self>, environments: Vec<ApiEnvironment>) {
        let service = Arc::clone(self);
        thread::spawn(move || {
            if let Err(error) = service.save_workspace(&[], &environments) {
                service.publish_notice(format!("工作区保存失败: {error}"));
            } else {
                service.reload_workspace_with_notice(String::from("工作区已保存"));
            }
        });
    }

    // ── Collection CRUD ──

    pub fn create_endpoint(
        &self,
        parent_id: Option<&str>,
        name: &str,
        method: &str,
        url: &str,
    ) -> Result<CollectionNode> {
        let id = format!("node-{}", Uuid::new_v4().simple());
        let snapshot = RequestSnapshot {
            method: method.to_string(),
            url: url.to_string(),
            ..Default::default()
        };
        let node = self.data_source.create_collection_node(
            &id,
            parent_id,
            NodeKind::Endpoint,
            name,
            method,
            url,
            &snapshot,
        )?;
        Ok(node)
    }

    pub fn create_endpoint_async(
        self: &Arc<Self>,
        parent_id: Option<String>,
        name: String,
        method: String,
        url: String,
    ) {
        let service = Arc::clone(self);
        thread::spawn(move || {
            match service.create_endpoint(parent_id.as_deref(), &name, &method, &url) {
                Ok(_) => service.reload_workspace_with_notice(format!("已创建端点 {}", name)),
                Err(e) => service.publish_notice(format!("创建端点失败: {e}")),
            }
        });
    }

    /// Create a test case as a child of an endpoint. Cases surface as scenarios
    /// under their parent request in the collection tree.
    pub fn create_case(&self, parent_id: &str, name: &str) -> Result<CollectionNode> {
        let parent = self
            .data_source
            .get_collection_node(parent_id)?
            .ok_or_else(|| anyhow!("父端点不存在"))?;
        if parent.kind != NodeKind::Endpoint {
            bail!("用例只能创建在端点下");
        }
        let parent_snapshot = parent.request.clone();
        let id = format!("case-{}", Uuid::new_v4().simple());
        let node = self.data_source.create_collection_node(
            &id,
            Some(parent_id),
            NodeKind::Case,
            name,
            &parent.method,
            &parent.url,
            &parent_snapshot,
        )?;
        Ok(node)
    }

    pub fn create_case_async(self: &Arc<Self>, parent_id: String, name: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.create_case(&parent_id, &name) {
            Ok(_) => service.reload_workspace_with_notice(format!("已创建用例 {}", name)),
            Err(e) => service.publish_notice(format!("创建用例失败: {e}")),
        });
    }

    pub fn create_folder(&self, parent_id: Option<&str>, name: &str) -> Result<CollectionNode> {
        let id = format!("folder-{}", Uuid::new_v4().simple());
        let node = self.data_source.create_collection_node(
            &id,
            parent_id,
            NodeKind::Folder,
            name,
            "",
            "",
            &RequestSnapshot::default(),
        )?;
        Ok(node)
    }

    pub fn create_folder_async(self: &Arc<Self>, parent_id: Option<String>, name: String) {
        let service = Arc::clone(self);
        thread::spawn(
            move || match service.create_folder(parent_id.as_deref(), &name) {
                Ok(_) => service.reload_workspace_with_notice(format!("已创建分组 {}", name)),
                Err(e) => service.publish_notice(format!("创建分组失败: {e}")),
            },
        );
    }

    pub fn delete_collection_item(&self, node_id: &str) -> Result<usize> {
        let count = self.data_source.delete_collection_node_recursive(node_id)?;
        Ok(count)
    }

    pub fn delete_collection_item_async(self: &Arc<Self>, node_id: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.delete_collection_item(&node_id) {
            Ok(count) => service.reload_workspace_with_notice(format!("已删除 {} 项", count)),
            Err(e) => service.publish_notice(format!("删除失败: {e}")),
        });
    }

    pub fn rename_collection_item(&self, node_id: &str, new_name: &str) -> Result<()> {
        let operation_id = Uuid::new_v4().simple().to_string();
        self.rename_collection_item_traced(node_id, new_name, &operation_id, Instant::now())
    }

    fn rename_collection_item_traced(
        &self,
        node_id: &str,
        new_name: &str,
        operation_id: &str,
        operation_started: Instant,
    ) -> Result<()> {
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            new_name_len = new_name.chars().count(),
            queue_duration_ms = operation_started.elapsed().as_millis(),
            step = "rename_started",
            "API 调试器重命名：开始执行"
        );

        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "load_node_started",
            "API 调试器重命名：开始读取节点"
        );
        let node = match self.data_source.get_collection_node(node_id) {
            Ok(Some(node)) => {
                tracing::info!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    node_kind = ?node.kind,
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "load_node_completed",
                    "API 调试器重命名：节点读取完成"
                );
                node
            }
            Ok(None) => {
                tracing::warn!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "load_node_failed",
                    "API 调试器重命名：节点不存在"
                );
                return Err(anyhow!("节点不存在"));
            }
            Err(error) => {
                tracing::warn!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    error = %error,
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "load_node_failed",
                    "API 调试器重命名：读取节点失败"
                );
                return Err(error);
            }
        };

        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "clone_snapshot_started",
            "API 调试器重命名：开始复制请求快照"
        );
        let snapshot = node.request.clone();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step_duration_ms = step_started.elapsed().as_millis(),
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "clone_snapshot_completed",
            "API 调试器重命名：请求快照复制完成"
        );

        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "database_update_started",
            "API 调试器重命名：开始更新数据库"
        );
        if let Err(error) = self.data_source.update_collection_node(
            node_id,
            new_name,
            &node.method,
            &node.url,
            &snapshot,
        ) {
            tracing::warn!(
                target: "qingqi::api_debugger::rename",
                operation_id,
                node_id,
                error = %error,
                step_duration_ms = step_started.elapsed().as_millis(),
                total_duration_ms = operation_started.elapsed().as_millis(),
                step = "database_update_failed",
                "API 调试器重命名：数据库更新失败"
            );
            return Err(error);
        }
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step_duration_ms = step_started.elapsed().as_millis(),
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "database_update_completed",
            "API 调试器重命名：数据库更新完成"
        );

        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "rename_persisted",
            "API 调试器重命名：持久化阶段完成"
        );
        Ok(())
    }

    pub fn rename_collection_item_async(self: &Arc<Self>, node_id: String, new_name: String) {
        let service = Arc::clone(self);
        let operation_id = Uuid::new_v4().simple().to_string();
        let operation_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            new_name_len = new_name.chars().count(),
            step = "worker_queued",
            "API 调试器重命名：后台任务已排队"
        );
        let worker_operation_id = operation_id.clone();
        let worker_node_id = node_id.clone();
        let worker_new_name = new_name.clone();
        let spawn_started = Instant::now();
        match thread::Builder::new()
            .name(String::from("api-debugger-rename"))
            .spawn(move || {
                tracing::info!(
                    target: "qingqi::api_debugger::rename",
                    operation_id = worker_operation_id,
                    node_id = worker_node_id,
                    queue_duration_ms = operation_started.elapsed().as_millis(),
                    step = "worker_started",
                    "API 调试器重命名：后台任务开始执行"
                );
                match service.rename_collection_item_traced(
                    &worker_node_id,
                    &worker_new_name,
                    &worker_operation_id,
                    operation_started,
                ) {
                    Ok(()) => service.reload_workspace_after_rename(
                        format!("已重命名为 {}", worker_new_name),
                        &worker_operation_id,
                        &worker_node_id,
                        operation_started,
                    ),
                    Err(error) => {
                        tracing::warn!(
                            target: "qingqi::api_debugger::rename",
                            operation_id = worker_operation_id,
                            node_id = worker_node_id,
                            error = %error,
                            total_duration_ms = operation_started.elapsed().as_millis(),
                            step = "rename_failed",
                            "API 调试器重命名：执行失败，开始发布错误通知"
                        );
                        let step_started = Instant::now();
                        service.publish_notice(format!("重命名失败: {error}"));
                        tracing::info!(
                            target: "qingqi::api_debugger::rename",
                            operation_id = worker_operation_id,
                            node_id = worker_node_id,
                            step_duration_ms = step_started.elapsed().as_millis(),
                            total_duration_ms = operation_started.elapsed().as_millis(),
                            step = "failure_notice_published",
                            "API 调试器重命名：错误通知发布完成"
                        );
                    }
                }
            }) {
            Ok(_) => tracing::info!(
                target: "qingqi::api_debugger::rename",
                operation_id,
                spawn_duration_ms = spawn_started.elapsed().as_millis(),
                step = "worker_spawned",
                "API 调试器重命名：后台线程创建完成"
            ),
            Err(error) => {
                tracing::warn!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    error = %error,
                    spawn_duration_ms = spawn_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "worker_spawn_failed",
                    "API 调试器重命名：后台线程创建失败"
                );
                self.publish_notice(format!("重命名失败: 无法创建后台任务: {error}"));
            }
        }
    }

    fn reload_workspace_after_rename(
        &self,
        notice: String,
        operation_id: &str,
        node_id: &str,
        operation_started: Instant,
    ) {
        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "collection_tree_reload_started",
            "API 调试器重命名：开始重载集合树"
        );
        let groups = match self.build_collection_tree() {
            Ok(groups) => {
                tracing::info!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    group_count = groups.len(),
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "collection_tree_reload_completed",
                    "API 调试器重命名：集合树重载完成"
                );
                groups
            }
            Err(error) => {
                tracing::warn!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    error = %error,
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "collection_tree_reload_failed",
                    "API 调试器重命名：集合树重载失败，使用空列表"
                );
                Vec::new()
            }
        };

        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "environments_reload_started",
            "API 调试器重命名：开始重载环境列表"
        );
        let environments = self.list_environments_ui();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            environment_count = environments.len(),
            step_duration_ms = step_started.elapsed().as_millis(),
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "environments_reload_completed",
            "API 调试器重命名：环境列表重载完成"
        );

        let step_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step = "state_lock_wait_started",
            "API 调试器重命名：开始等待状态锁"
        );
        match self.state.lock() {
            Ok(mut state) => {
                let lock_wait_duration_ms = step_started.elapsed().as_millis();
                state.pending_groups = Some(groups);
                state.pending_environments = Some(environments);
                state.pending_notice = Some(notice);
                tracing::info!(
                    target: "qingqi::api_debugger::rename",
                    operation_id,
                    node_id,
                    lock_wait_duration_ms,
                    step_duration_ms = step_started.elapsed().as_millis(),
                    total_duration_ms = operation_started.elapsed().as_millis(),
                    step = "state_published",
                    "API 调试器重命名：工作区状态发布完成"
                );
            }
            Err(error) => tracing::warn!(
                target: "qingqi::api_debugger::rename",
                operation_id,
                node_id,
                error = %error,
                step_duration_ms = step_started.elapsed().as_millis(),
                total_duration_ms = operation_started.elapsed().as_millis(),
                step = "state_publish_failed",
                "API 调试器重命名：状态锁已损坏，工作区状态发布失败"
            ),
        }

        let notify_started = Instant::now();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "render_event_publish_started",
            "API 调试器重命名：开始发布状态变更事件"
        );
        self.notify_updated();
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            step_duration_ms = notify_started.elapsed().as_millis(),
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "render_event_publish_completed",
            "API 调试器重命名：状态变更事件发布完成"
        );
        tracing::info!(
            target: "qingqi::api_debugger::rename",
            operation_id,
            node_id,
            total_duration_ms = operation_started.elapsed().as_millis(),
            step = "rename_completed",
            "API 调试器重命名：全部步骤完成"
        );
    }

    // ── Import ──

    pub fn import_from_curl(&self, curl_text: &str) -> Result<CollectionNode> {
        let parsed =
            crate::curl_parser::parse_curl(curl_text).map_err(|e| anyhow!("cURL 解析失败: {e}"))?;
        let (url, query_rows) = split_request_url(&parsed.url);
        let path_rows = extract_path_parameter_names(&url)
            .into_iter()
            .map(|name| KeyValueRow::new(name, ""))
            .collect::<Vec<_>>();
        let mut body_payloads = RequestBody::migrate_legacy(parsed.body_mode, &parsed.body);
        if !parsed.form_data.is_empty() {
            body_payloads.form_data = parsed.form_data.clone();
        }
        let id = format!("node-{}", Uuid::new_v4().simple());
        let snapshot = RequestSnapshot {
            method: parsed.method.clone(),
            url: url.clone(),
            params_text: format_kv_rows(&query_rows),
            path_params_text: format_kv_rows(&path_rows),
            headers_text: parsed
                .headers
                .iter()
                .map(|h| format!("{}={}", h.key, h.value))
                .collect::<Vec<_>>()
                .join("\n"),
            body_text: parsed.body.clone(),
            body_mode: parsed.body_mode.as_str().to_string(),
            body_payloads,
            auth_type: parsed.auth_type.clone(),
            auth_value: parsed.auth_value.clone(),
            ..Default::default()
        };
        self.data_source.create_collection_node(
            &id,
            None,
            NodeKind::Endpoint,
            &parsed.url,
            &parsed.method,
            &url,
            &snapshot,
        )
    }

    pub fn import_from_curl_async(self: &Arc<Self>, curl_text: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.import_from_curl(&curl_text) {
            Ok(node) => {
                service.reload_workspace_with_notice(format!("已导入 cURL 请求: {}", node.name))
            }
            Err(e) => service.publish_notice(format!("cURL 导入失败: {e}")),
        });
    }

    pub fn import_from_openapi(&self, content: &str) -> Result<Vec<CollectionNode>> {
        let collection = crate::import_openapi::parse_openapi(content)
            .map_err(|e| anyhow!("OpenAPI 解析失败: {e}"))?;
        self.persist_imported_collection(collection)
    }

    pub fn import_from_postman(&self, content: &str) -> Result<Vec<CollectionNode>> {
        let collection = crate::import_postman::parse_postman(content)
            .map_err(|e| anyhow!("Postman 解析失败: {e}"))?;
        self.persist_imported_collection(collection)
    }

    fn persist_imported_collection(
        &self,
        collection: crate::import_openapi::ImportedCollection,
    ) -> Result<Vec<CollectionNode>> {
        let mut nodes = Vec::new();
        let mut folder_ids = HashMap::<String, String>::new();
        for endpoint in &collection.endpoints {
            let id = format!("node-{}", Uuid::new_v4().simple());
            let parent_id = if let Some(folder_path) = endpoint.parent_folder.as_deref() {
                let mut parent_id = None;
                let mut current_path = String::new();
                for folder_name in folder_path.split('/').filter(|name| !name.is_empty()) {
                    if !current_path.is_empty() {
                        current_path.push('/');
                    }
                    current_path.push_str(folder_name);
                    let folder_id = if let Some(existing_id) = folder_ids.get(&current_path) {
                        existing_id.clone()
                    } else {
                        let folder_id = format!("folder-{}", Uuid::new_v4().simple());
                        self.data_source.create_collection_node(
                            &folder_id,
                            parent_id.as_deref(),
                            NodeKind::Folder,
                            folder_name,
                            "",
                            "",
                            &RequestSnapshot::default(),
                        )?;
                        folder_ids.insert(current_path.clone(), folder_id.clone());
                        folder_id
                    };
                    parent_id = Some(folder_id);
                }
                parent_id
            } else {
                None
            };
            let node = self.data_source.create_collection_node(
                &id,
                parent_id.as_deref(),
                NodeKind::Endpoint,
                &endpoint.name,
                &endpoint.method,
                &endpoint.url,
                &endpoint.snapshot,
            )?;
            nodes.push(node);
        }
        Ok(nodes)
    }

    pub fn import_from_openapi_async(self: &Arc<Self>, content: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.import_from_openapi(&content) {
            Ok(nodes) => service
                .reload_workspace_with_notice(format!("已从 OpenAPI 导入 {} 个端点", nodes.len())),
            Err(e) => service.publish_notice(format!("OpenAPI 导入失败: {e}")),
        });
    }

    pub fn import_from_postman_async(self: &Arc<Self>, content: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.import_from_postman(&content) {
            Ok(nodes) => service
                .reload_workspace_with_notice(format!("已从 Postman 导入 {} 个端点", nodes.len())),
            Err(e) => service.publish_notice(format!("Postman 导入失败: {e}")),
        });
    }

    // ── Export ──

    pub fn export_collection_as_openapi(&self) -> Result<String> {
        let nodes = self.data_source.list_collection_nodes()?;
        let mut paths = serde_json::Map::new();
        for node in &nodes {
            if node.kind != NodeKind::Endpoint {
                continue;
            }
            let snapshot = &node.request;
            let method = snapshot.method.to_lowercase();
            let path_key = if snapshot.url.is_empty() {
                node.url.clone()
            } else {
                snapshot.url.clone()
            };
            let path_item = serde_json::json!({
                method: {
                    "summary": node.name,
                    "responses": { "200": { "description": "OK" } }
                }
            });
            if let Some(obj) = path_item.as_object() {
                if let Some(existing) = paths.get_mut(&path_key) {
                    if let Some(existing_obj) = existing.as_object_mut() {
                        for (k, v) in obj {
                            existing_obj.insert(k.clone(), v.clone());
                        }
                    }
                } else {
                    paths.insert(path_key, path_item);
                }
            }
        }
        let doc = serde_json::json!({
            "openapi": "3.0.0",
            "info": { "title": "API", "version": "1.0.0" },
            "paths": serde_json::Value::Object(paths),
        });
        Ok(serde_json::to_string_pretty(&doc)?)
    }

    // ── History ──

    pub fn list_history(&self, tab_id: &str, limit: i64) -> Result<Vec<crate::model::HttpHistory>> {
        self.data_source.list_history(tab_id, limit)
    }

    pub fn clear_history(&self, tab_id: &str) -> Result<usize> {
        self.data_source.clear_history(tab_id)
    }

    // ── Collection node lookup ──

    pub fn get_collection_node(&self, id: &str) -> Result<Option<CollectionNode>> {
        self.data_source.get_collection_node(id)
    }

    pub fn send_request(
        self: &Arc<Self>,
        environment: ApiEnvironment,
        request: ApiRequest,
        pre_ops_text: &str,
        post_ops_text: &str,
    ) -> Result<()> {
        let my_gen = {
            let mut state = self
                .state
                .lock()
                .map_err(|_| anyhow!("api state poisoned"))?;
            if state.in_flight {
                bail!("已有请求正在执行");
            }
            state.in_flight = true;
            state.pending_response = None;
            state.pending_error = None;
            self.generation
                .fetch_add(1, Ordering::SeqCst)
                .wrapping_add(1)
        };
        self.notify_updated();

        let service = Arc::clone(self);
        let pre_ops = pre_ops_text.to_string();
        let post_ops = post_ops_text.to_string();
        thread::spawn(move || {
            // Load the persisted variable stores so chained values (extracted by
            // earlier requests) resolve in this one. Module scope is not yet keyed
            // from the UI, so it stays empty for now.
            let env_store = service
                .data_source
                .list_variables(VariableScope::Environment, &environment.name)
                .unwrap_or_default();
            let global_store = service
                .data_source
                .list_variables(VariableScope::Global, "")
                .unwrap_or_default();
            let result = perform_request(
                &environment,
                &request,
                &pre_ops,
                &env_store,
                &[],
                &global_store,
            );

            // Discard if a newer request started or the user cancelled.
            if service.generation.load(Ordering::SeqCst) != my_gen {
                return;
            }

            // Post-process a successful response before taking the state lock so
            // the (potentially I/O-bound) variable persistence does not hold it:
            //   1. `extract` rules pull values from the body and are written back
            //      to the environment-scoped store, so the next request in the
            //      chain can reference them (request chaining).
            //   2. assertions are evaluated and summarised into the logs.
            let result = match result {
                Ok(mut resp) => {
                    if !post_ops.is_empty() {
                        let extracted = script_service::extract_variables(&post_ops, &resp.body);
                        if !extracted.is_empty() {
                            let mut names: Vec<String> = extracted.keys().cloned().collect();
                            names.sort();
                            for (key, value) in &extracted {
                                log_error!(
                                    service.data_source.upsert_variable(
                                        VariableScope::Environment,
                                        &environment.name,
                                        key,
                                        value,
                                    ),
                                    warn,
                                    "保存提取变量失败"
                                );
                            }
                            resp.logs.push(format!("提取变量: {}", names.join(", ")));
                        }
                        let assertion_results =
                            script_service::run_assertions(&post_ops, resp.status_code, &resp.body);
                        if !assertion_results.is_empty() {
                            let summary =
                                script_service::format_assertion_results(&assertion_results);
                            resp.logs.push(format!("断言结果:\n{summary}"));
                            resp.assertion_results = assertion_results;
                        }
                    }
                    Ok(resp)
                }
                Err(error) => Err(error),
            };

            let recorded = {
                let mut state = match service.state.lock() {
                    Ok(state) => state,
                    Err(_) => return,
                };
                if service.generation.load(Ordering::SeqCst) != my_gen {
                    return;
                }
                state.in_flight = false;
                match result {
                    Ok(resp) => {
                        let snapshot = resp.clone();
                        state.pending_response = Some(resp);
                        state.pending_error = None;
                        Some(snapshot)
                    }
                    Err(error) => {
                        state.pending_error = Some(error.to_string());
                        let resp = ApiResponse {
                            status_line: String::from("请求失败"),
                            status_code: 0,
                            duration_ms: 0,
                            size_bytes: 0,
                            body: format!("{{\n  \"error\": {:?}\n}}", error.to_string()),
                            headers: String::new(),
                            cookies: String::new(),
                            content_type: String::new(),
                            request_dump: String::new(),
                            curl: String::new(),
                            logs: vec![format!("请求失败: {error}")],
                            assertion_results: Vec::new(),
                            body_bytes: None,
                        };
                        let snapshot = resp.clone();
                        state.pending_response = Some(resp);
                        Some(snapshot)
                    }
                }
            };

            // Persist history from the recorded response snapshot.
            if let Some(resp) = recorded {
                let title = resp.status_line.clone();
                let method = request.method.label().to_string();
                let url_str = build_final_url(&environment, &request);
                let node_id = request.node_id.clone();
                log_error!(
                    service.data_source.insert_history(
                        &node_id,
                        &method,
                        &url_str,
                        resp.status_code as i64,
                        &title,
                        &resp.body,
                    ),
                    warn,
                    "保存请求历史失败"
                );
            }

            service.notify_updated();
        });

        Ok(())
    }

    // ── Environment CRUD (real actions) ──

    pub fn create_environment(&self, name: &str, base_url: &str) -> Result<ApiEnvironment> {
        let id = format!("env-{}", Uuid::new_v4().simple());
        let env = self.data_source.create_environment(&id, name, base_url)?;
        let full = self.data_source.list_environments()?;
        let result = full
            .iter()
            .find(|f| f.env.id == id)
            .map(env_full_to_ui)
            .unwrap_or_else(|| ApiEnvironment {
                name: env.name,
                badge: name
                    .chars()
                    .next()
                    .map(|c| c.to_string())
                    .unwrap_or_default(),
                color: 0x3E7C74,
                base_url: env.base_url,
                variables: Vec::new(),
                headers: Vec::new(),
            });
        Ok(result)
    }

    pub fn create_environment_async(self: &Arc<Self>, name: String, base_url: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.create_environment(&name, &base_url) {
            Ok(env) => service.reload_workspace_with_notice(format!("已创建环境 {}", env.name)),
            Err(error) => service.publish_notice(format!("创建环境失败: {error}")),
        });
    }

    pub fn duplicate_environment(&self, source_index: usize) -> Result<ApiEnvironment> {
        let envs_full = self.data_source.list_environments()?;
        let source = envs_full
            .get(source_index)
            .ok_or_else(|| anyhow!("环境索引 {source_index} 超出范围"))?;
        let new_id = format!("env-{}", Uuid::new_v4().simple());
        let new_name = format!("{} 副本", source.env.name);
        let new_env =
            self.data_source
                .create_environment(&new_id, &new_name, &source.env.base_url)?;
        // Copy variables
        for var in &source.variables {
            self.data_source.upsert_env_variable(
                &new_id,
                var.enabled,
                &var.var_key,
                &var.var_value,
            )?;
        }
        // Copy headers
        let header_rows: Vec<(bool, String, String)> = source
            .headers
            .iter()
            .map(|h| (h.enabled, h.header_key.clone(), h.header_value.clone()))
            .collect();
        if !header_rows.is_empty() {
            self.data_source
                .replace_env_headers(&new_id, &header_rows)?;
        }
        Ok(ApiEnvironment {
            name: new_env.name,
            badge: new_name
                .chars()
                .next()
                .map(|c| c.to_string())
                .unwrap_or_default(),
            color: 0x3E7C74,
            base_url: new_env.base_url,
            variables: source
                .variables
                .iter()
                .map(|v| KeyValueRow {
                    enabled: v.enabled,
                    key: v.var_key.clone(),
                    value: v.var_value.clone(),
                    value_type: String::new(),
                    description: String::new(),
                })
                .collect(),
            headers: source
                .headers
                .iter()
                .map(|h| KeyValueRow {
                    enabled: h.enabled,
                    key: h.header_key.clone(),
                    value: h.header_value.clone(),
                    value_type: String::new(),
                    description: String::new(),
                })
                .collect(),
        })
    }

    pub fn duplicate_environment_async(self: &Arc<Self>, source_index: usize) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.duplicate_environment(source_index) {
            Ok(env) => service.reload_workspace_with_notice(format!("已复制为 {}", env.name)),
            Err(error) => service.publish_notice(format!("复制环境失败: {error}")),
        });
    }

    pub fn delete_environment_by_index(&self, index: usize) -> Result<bool> {
        let envs_full = self.data_source.list_environments()?;
        if envs_full.len() <= 1 {
            bail!("至少保留一个环境");
        }
        let target = envs_full
            .get(index)
            .ok_or_else(|| anyhow!("环境索引 {index} 超出范围"))?;
        let deleted = self.data_source.delete_environment(&target.env.id)?;
        Ok(deleted)
    }

    pub fn delete_environment_by_index_async(self: &Arc<Self>, index: usize) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.delete_environment_by_index(index) {
            Ok(true) => service.reload_workspace_with_notice(String::from("已删除环境")),
            Ok(false) => service.publish_notice(String::from("环境未删除")),
            Err(error) => service.publish_notice(format!("删除环境失败: {error}")),
        });
    }

    pub fn save_environment_fields(
        &self,
        index: usize,
        name: &str,
        base_url: &str,
        variables_kv: &str,
        headers_kv: &str,
    ) -> Result<()> {
        let envs_full = self.data_source.list_environments()?;
        let target = envs_full
            .get(index)
            .ok_or_else(|| anyhow!("环境索引 {index} 超出范围"))?;
        let env_id = target.env.id.clone();
        self.data_source
            .update_environment(&env_id, name, base_url)?;
        let var_rows: Vec<(bool, String, String)> = parse_kv_lines(variables_kv);
        self.data_source.replace_env_variables(&env_id, &var_rows)?;
        let hdr_rows: Vec<(bool, String, String)> = parse_kv_lines(headers_kv);
        self.data_source.replace_env_headers(&env_id, &hdr_rows)?;
        Ok(())
    }

    pub fn save_environment_fields_async(
        self: &Arc<Self>,
        index: usize,
        name: String,
        base_url: String,
        variables_kv: String,
        headers_kv: String,
    ) {
        let service = Arc::clone(self);
        thread::spawn(move || {
            match service.save_environment_fields(
                index,
                &name,
                &base_url,
                &variables_kv,
                &headers_kv,
            ) {
                Ok(()) => service.reload_workspace_with_notice(format!("已保存环境 {}", name)),
                Err(error) => service.publish_notice(format!("保存环境失败: {error}")),
            }
        });
    }

    pub fn import_environments_json_async(self: &Arc<Self>, content: String) {
        let service = Arc::clone(self);
        thread::spawn(move || match service.import_environments_json(&content) {
            Ok(count) => service.reload_workspace_with_notice(format!("已导入 {count} 个环境")),
            Err(error) => service.publish_notice(format!("环境导入失败: {error}")),
        });
    }
}

pub fn format_auth_for_input(auth_type: &str, auth_value: &str) -> String {
    let t = auth_type.trim().to_lowercase();
    let v = auth_value.trim();
    if t.is_empty() || v.is_empty() {
        return String::new();
    }
    match t.as_str() {
        "bearer" => format!("Authorization=Bearer {v}"),
        "basic" => format!("Authorization=Basic {v}"),
        "apikey" => format!("X-API-Key={v}"),
        _ => format!("{}={}", t.to_uppercase(), v),
    }
}

impl HttpMethod {
    pub fn from_label(s: &str) -> Self {
        match s.to_uppercase().as_str() {
            "POST" => Self::Post,
            "PUT" => Self::Put,
            "PATCH" => Self::Patch,
            "DELETE" | "DEL" => Self::Delete,
            "HEAD" => Self::Head,
            "OPTIONS" => Self::Options,
            _ => Self::Get,
        }
    }
}
