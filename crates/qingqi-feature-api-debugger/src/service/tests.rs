//! service 层单元测试（自 service.rs 内联模块迁出）。

use super::*;
use crate::model::RequestSnapshot;
use crate::variable_service;
use qingqi_plugin::{database::DatabaseService, storage::AppPaths};
use std::fs;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use url::Url;

fn resolve_with_temp(
    text: &str,
    temporary: &HashMap<String, String>,
    env_vars: &HashMap<String, String>,
) -> String {
    variable_service::resolve_text(
        text,
        temporary,
        env_vars,
        &[],
        &HashMap::new(),
        &[],
        &HashMap::new(),
        &[],
    )
}
fn temp_store() -> ApiDebuggerDataSource {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let dir = std::env::temp_dir().join(format!("qingqi-api-svc-test-{nanos}"));
    let _ = fs::create_dir_all(&dir);
    let database = Arc::new(DatabaseService::new(AppPaths::for_test(dir.clone())));
    database
        .register_database(qingqi_plugin::database::DatabaseSpec::path(
            "api_debugger/main",
            dir.join("test.db"),
        ))
        .unwrap();
    ApiDebuggerDataSource::open(database, "api_debugger/main").unwrap()
}

fn service_with_store(store: ApiDebuggerDataSource) -> ApiService {
    ApiService {
        state: Mutex::new(ApiServiceState {
            in_flight: false,
            pending_response: None,
            pending_error: None,
            pending_notice: None,
            pending_groups: None,
            pending_environments: None,
        }),
        update_subscribers: Mutex::new(Vec::new()),
        data_source: store,
        generation: AtomicU64::new(0),
        revision: AtomicU64::new(0),
    }
}

#[test]
fn state_change_notifies_subscribers() {
    let service = service_with_store(temp_store());
    let updates = service.subscribe_updates();

    service.publish_notice(String::from("updated"));

    updates
        .recv_timeout(Duration::from_secs(1))
        .expect("state change event");
    assert_eq!(service.take_pending_notice().as_deref(), Some("updated"));
}

#[test]
fn build_groups_empty_store() {
    let store = temp_store();
    let nodes = store.list_collection_nodes().unwrap();
    let groups = build_groups_from_nodes(&nodes);
    assert!(groups.is_empty());
}

#[test]
fn build_groups_with_folder_and_endpoints() {
    let store = temp_store();

    store
        .create_collection_node(
            "folder-1",
            None,
            NodeKind::Folder,
            "用户模块",
            "",
            "",
            &RequestSnapshot::default(),
        )
        .unwrap();
    store
        .create_collection_node(
            "ep-1",
            Some("folder-1"),
            NodeKind::Endpoint,
            "/user/info",
            "GET",
            "/api/v1/user/info",
            &RequestSnapshot {
                method: "GET".into(),
                url: "/api/v1/user/info".into(),
                params_text: "page=1".into(),
                headers_text: "Authorization=Bearer tok".into(),
                ..Default::default()
            },
        )
        .unwrap();
    store
        .create_collection_node(
            "ep-2",
            Some("folder-1"),
            NodeKind::Endpoint,
            "/user/login",
            "POST",
            "/api/v1/user/login",
            &RequestSnapshot {
                method: "POST".into(),
                url: "/api/v1/user/login".into(),
                body_text: r#"{"email":"a@b.com"}"#.into(),
                ..Default::default()
            },
        )
        .unwrap();

    let nodes = store.list_collection_nodes().unwrap();
    let groups = build_groups_from_nodes(&nodes);

    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].name, "用户模块");
    assert_eq!(groups[0].requests.len(), 2);

    assert_eq!(groups[0].requests[0].title, "/user/info");
    assert_eq!(groups[0].requests[0].method, HttpMethod::Get);
    assert_eq!(groups[0].requests[0].path, "/api/v1/user/info");
    assert_eq!(groups[0].requests[0].params.len(), 1);
    assert_eq!(groups[0].requests[0].params[0].key, "page");
    assert_eq!(groups[0].requests[0].headers.len(), 1);
    assert_eq!(groups[0].requests[0].headers[0].key, "Authorization");

    assert_eq!(groups[0].requests[1].title, "/user/login");
    assert_eq!(groups[0].requests[1].method, HttpMethod::Post);
    assert_eq!(groups[0].requests[1].body, r#"{"email":"a@b.com"}"#);
}

#[test]
fn build_groups_root_endpoints_get_default_group() {
    let store = temp_store();

    store
        .create_collection_node(
            "ep-root",
            None,
            NodeKind::Endpoint,
            "health",
            "GET",
            "/health",
            &RequestSnapshot::default(),
        )
        .unwrap();

    let nodes = store.list_collection_nodes().unwrap();
    let groups = build_groups_from_nodes(&nodes);

    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].name, "默认");
    assert_eq!(groups[0].requests.len(), 1);
    assert_eq!(groups[0].requests[0].title, "health");
}

#[test]
fn case_nodes_load_as_endpoint_scenarios() {
    let store = temp_store();

    store
        .create_collection_node(
            "ep-cases",
            None,
            NodeKind::Endpoint,
            "下单",
            "POST",
            "/orders",
            &RequestSnapshot::default(),
        )
        .unwrap();
    store
        .create_collection_node(
            "case-1",
            Some("ep-cases"),
            NodeKind::Case,
            "正常下单",
            "",
            "",
            &RequestSnapshot::default(),
        )
        .unwrap();
    store
        .create_collection_node(
            "case-2",
            Some("ep-cases"),
            NodeKind::Case,
            "库存不足",
            "",
            "",
            &RequestSnapshot::default(),
        )
        .unwrap();

    let nodes = store.list_collection_nodes().unwrap();
    let groups = build_groups_from_nodes(&nodes);

    // The endpoint loads as a single request; its two cases become scenarios
    // and are not promoted to standalone requests.
    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].requests.len(), 1);
    let request = &groups[0].requests[0];
    assert_eq!(request.title, "下单");
    assert_eq!(request.scenarios.len(), 2);
    let names: Vec<&str> = request.scenarios.iter().map(|s| s.name.as_str()).collect();
    assert!(names.contains(&"正常下单"));
    assert!(names.contains(&"库存不足"));
    assert_eq!(request.scenarios[0].node_id, "case-1");
    let scenario_request = request.scenarios[0]
        .request
        .as_deref()
        .expect("scenario carries request variant");
    assert_eq!(scenario_request.node_id, "case-1");
    assert_eq!(scenario_request.title, "正常下单");
    assert_eq!(scenario_request.path, "/orders");
}

#[test]
fn create_case_copies_parent_request_snapshot() {
    let service = service_with_store(temp_store());
    let parent = service
        .create_endpoint(None, "登录", "POST", "/login")
        .expect("endpoint");
    let mut request = ApiRequest {
        node_id: parent.id.clone(),
        title: "登录".into(),
        method: HttpMethod::Post,
        path: "/login".into(),
        params: vec![KeyValueRow::new("debug", "1")],
        path_rows: Vec::new(),
        body: r#"{"account":"demo"}"#.into(),
        body_mode: BodyMode::Json,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: vec![KeyValueRow::new("X-App", "qingqi")],
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: "set token=abc".into(),
        post_ops: "status == 200".into(),
        scenarios: Vec::new(),
    };
    service
        .persist_endpoint_snapshot("登录", "POST", "/login", &request)
        .expect("persist endpoint");

    let case = service.create_case(&parent.id, "错误密码").expect("case");
    let snapshot = &case.request;
    assert_eq!(case.parent_id.as_deref(), Some(parent.id.as_str()));
    assert_eq!(case.method, "POST");
    assert_eq!(case.url, "/login");
    assert_eq!(snapshot.body_text, r#"{"account":"demo"}"#);
    assert_eq!(snapshot.pre_ops_text, "set token=abc");
    assert_eq!(snapshot.post_ops_text, "status == 200");

    request.node_id = case.id.clone();
    request.title = "错误密码".into();
    request.body = r#"{"account":"wrong"}"#.into();
    service
        .persist_endpoint_snapshot("错误密码", "POST", "/login", &request)
        .expect("persist case variant");
    let updated_case = service
        .get_collection_node(&case.id)
        .unwrap()
        .expect("case node");
    let updated_snapshot = &updated_case.request;
    assert_eq!(updated_case.name, "错误密码");
    assert_eq!(updated_snapshot.body_text, r#"{"account":"wrong"}"#);
}

#[test]
fn build_groups_nested_folders_preserve_hierarchy() {
    let store = temp_store();

    store
        .create_collection_node(
            "folder-a",
            None,
            NodeKind::Folder,
            "API",
            "",
            "",
            &RequestSnapshot::default(),
        )
        .unwrap();
    store
        .create_collection_node(
            "folder-b",
            Some("folder-a"),
            NodeKind::Folder,
            "Users",
            "",
            "",
            &RequestSnapshot::default(),
        )
        .unwrap();
    store
        .create_collection_node(
            "ep-deep",
            Some("folder-b"),
            NodeKind::Endpoint,
            "/user/list",
            "GET",
            "/api/users",
            &RequestSnapshot::default(),
        )
        .unwrap();

    let nodes = store.list_collection_nodes().unwrap();
    let groups = build_groups_from_nodes(&nodes);

    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].name, "API");
    assert_eq!(groups[0].requests.len(), 0);
    assert_eq!(groups[0].folders.len(), 1);
    assert_eq!(groups[0].folders[0].name, "Users");
    assert_eq!(groups[0].folders[0].requests.len(), 1);
    assert_eq!(groups[0].folders[0].requests[0].title, "/user/list");
}

#[test]
fn snapshot_roundtrip_via_request_to_snapshot() {
    let request = ApiRequest {
        node_id: String::new(),
        title: String::from("test"),
        method: HttpMethod::Post,
        path: String::from("/api/test"),
        params: vec![KeyValueRow::new("page", "1")],
        path_rows: vec![KeyValueRow::new("id", "42")],
        body: String::from(r#"{"key":"val"}"#),
        body_mode: BodyMode::Json,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: vec![KeyValueRow::new("Content-Type", "application/json")],
        cookies: vec![KeyValueRow::new("sid", "abc")],
        auth: vec![KeyValueRow::new("Authorization", "Bearer tok")],
        pre_ops: String::from("set x=1"),
        post_ops: String::from("extract id=$.id"),
        scenarios: Vec::new(),
    };

    let snapshot = request_to_snapshot("POST", "/api/test", &request);
    assert_eq!(snapshot.method, "POST");
    assert_eq!(snapshot.url, "/api/test");
    assert!(snapshot.params_text.contains("page=1"));
    assert!(snapshot.path_params_text.contains("id=42"));
    assert!(
        snapshot
            .headers_text
            .contains("Content-Type=application/json")
    );
    assert!(snapshot.cookies_text.contains("sid=abc"));
    assert_eq!(snapshot.auth_type, "bearer");
    assert_eq!(snapshot.auth_value, "tok");
    assert_eq!(snapshot.body_text, r#"{"key":"val"}"#);
    assert_eq!(snapshot.body_mode, "json");
    assert_eq!(snapshot.pre_ops_text, "set x=1");
    assert_eq!(snapshot.post_ops_text, "extract id=$.id");
}

#[test]
fn code_snippet_includes_auth_cookies_and_query() {
    let environment = ApiEnvironment {
        name: "Test".into(),
        badge: "T".into(),
        color: 0,
        base_url: "https://api.example.com".into(),
        variables: Vec::new(),
        headers: vec![KeyValueRow::new("X-Env", "envval")],
    };
    let mut apikey = KeyValueRow::new("api_key", "secret");
    apikey.description = "query".into();
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Get,
        path: "/users".into(),
        params: vec![KeyValueRow::new("page", "2")],
        path_rows: Vec::new(),
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: vec![KeyValueRow::new("Accept", "application/json")],
        cookies: vec![KeyValueRow::new("sid", "abc")],
        auth: vec![apikey],
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    let curl = code_snippet(&environment, &request, crate::code_gen::CodeLanguage::Curl);
    assert!(
        curl.contains("https://api.example.com/users"),
        "url: {curl}"
    );
    assert!(curl.contains("page=2"), "params: {curl}");
    assert!(curl.contains("api_key=secret"), "query auth: {curl}");
    assert!(curl.contains("Accept: application/json"), "header: {curl}");
    assert!(curl.contains("X-Env: envval"), "env header: {curl}");
    assert!(curl.contains("Cookie: sid=abc"), "cookie: {curl}");
}

#[test]
fn code_snippet_includes_enabled_path_rows() {
    let environment = ApiEnvironment {
        name: "Test".into(),
        badge: "T".into(),
        color: 0,
        base_url: "https://api.example.com".into(),
        variables: vec![KeyValueRow::new("USER_ID", "42")],
        headers: Vec::new(),
    };
    let mut disabled = KeyValueRow::new("ignored", "disabled");
    disabled.enabled = false;
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Get,
        path: "/users".into(),
        params: Vec::new(),
        path_rows: vec![KeyValueRow::new("id", "{{USER_ID}}"), disabled],
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    let curl = code_snippet(&environment, &request, crate::code_gen::CodeLanguage::Curl);
    assert!(
        curl.contains("https://api.example.com/users/42"),
        "url: {curl}"
    );
    assert!(!curl.contains("disabled"), "url: {curl}");
}

#[test]
fn request_path_with_segments_appends_enabled_rows() {
    let mut disabled = KeyValueRow::new("disabled", "off");
    disabled.enabled = false;
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Get,
        path: "/api".into(),
        params: Vec::new(),
        path_rows: vec![KeyValueRow::new("version", "/v1/"), disabled],
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    let path = request_path_with_segments(&request, |value| value.to_string());
    assert_eq!(path.unwrap(), "/api/v1");
}

#[test]
fn code_snippet_form_urlencoded_uses_form_data() {
    let environment = ApiEnvironment {
        name: "Test".into(),
        badge: "T".into(),
        color: 0,
        base_url: "https://h.example.com".into(),
        variables: Vec::new(),
        headers: Vec::new(),
    };
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Post,
        path: "/submit".into(),
        params: Vec::new(),
        path_rows: Vec::new(),
        body: "a=1\nb=2".into(),
        body_mode: BodyMode::FormUrlEncoded,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    let curl = code_snippet(&environment, &request, crate::code_gen::CodeLanguage::Curl);
    assert!(curl.contains("--data-raw"), "data flag: {curl}");
    assert!(curl.contains("a=1&b=2"), "form body: {curl}");
}

#[test]
fn build_form_urlencoded_body_uses_enabled_kv_lines() {
    let body = build_form_urlencoded_body("a=1\n# disabled=x\nb=2");
    assert_eq!(body, "a=1&b=2");
}

#[test]
fn persist_endpoint_roundtrip() {
    let store = temp_store();

    store
        .create_collection_node(
            "ep-persist",
            None,
            NodeKind::Endpoint,
            "/api/test",
            "GET",
            "/api/test",
            &RequestSnapshot::default(),
        )
        .unwrap();

    let request = ApiRequest {
        node_id: String::new(),
        title: String::from("/api/test"),
        method: HttpMethod::Post,
        path: String::from("/api/test/v2"),
        params: vec![KeyValueRow::new("id", "1")],
        path_rows: Vec::new(),
        body: String::from(r#"{"data": true}"#),
        body_mode: BodyMode::Json,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: vec![KeyValueRow::new("X-Test", "yes")],
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    let snapshot = request_to_snapshot("POST", "/api/test/v2", &request);
    store
        .update_collection_node("ep-persist", "/api/test", "POST", "/api/test/v2", &snapshot)
        .unwrap();

    let node = store.get_collection_node("ep-persist").unwrap().unwrap();
    assert_eq!(node.method, "POST");
    assert_eq!(node.url, "/api/test/v2");

    let restored = &node.request;
    assert_eq!(restored.method, "POST");
    assert_eq!(restored.url, "/api/test/v2");
    assert!(restored.body_text.contains("data"));
}

#[test]
fn default_environments_are_honest() {
    let envs = default_environments();
    assert_eq!(envs.len(), 1);
    assert_eq!(envs[0].name, "默认环境");
    assert_eq!(envs[0].base_url, "http://127.0.0.1:8000");
}

#[test]
fn parse_kv_and_format_roundtrip() {
    let text = "key1=value1\nkey2=value2\n\nkey3=val=ue3";
    let rows = parse_kv_text(text);
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0].key, "key1");
    assert_eq!(rows[0].value, "value1");
    assert_eq!(rows[2].value, "val=ue3");

    let formatted = format_kv_rows(&rows);
    assert!(formatted.contains("key1=value1"));
    assert!(formatted.contains("key3=val=ue3"));
}

#[test]
fn http_method_from_label() {
    assert_eq!(HttpMethod::from_label("get"), HttpMethod::Get);
    assert_eq!(HttpMethod::from_label("POST"), HttpMethod::Post);
    assert_eq!(HttpMethod::from_label("Put"), HttpMethod::Put);
    assert_eq!(HttpMethod::from_label("PATCH"), HttpMethod::Patch);
    assert_eq!(HttpMethod::from_label("delete"), HttpMethod::Delete);
    assert_eq!(HttpMethod::from_label("DEL"), HttpMethod::Delete);
    assert_eq!(HttpMethod::from_label("unknown"), HttpMethod::Get);
}

#[test]
fn http_method_head_options_and_allows_body() {
    assert_eq!(HttpMethod::from_label("HEAD"), HttpMethod::Head);
    assert_eq!(HttpMethod::from_label("options"), HttpMethod::Options);
    assert_eq!(HttpMethod::Head.label(), "HEAD");
    assert_eq!(HttpMethod::Options.label(), "OPTIONS");
    assert!(!HttpMethod::Get.allows_body());
    assert!(!HttpMethod::Head.allows_body());
    assert!(HttpMethod::Post.allows_body());
    assert!(HttpMethod::Put.allows_body());
    assert!(HttpMethod::Delete.allows_body());
    assert!(HttpMethod::Options.allows_body());
}

#[test]
fn default_content_type_maps_body_modes() {
    assert_eq!(
        default_content_type(BodyMode::Json),
        Some("application/json")
    );
    assert_eq!(default_content_type(BodyMode::Xml), Some("application/xml"));
    assert_eq!(
        default_content_type(BodyMode::FormUrlEncoded),
        Some("application/x-www-form-urlencoded")
    );
    assert!(default_content_type(BodyMode::Text).is_some());
    assert_eq!(default_content_type(BodyMode::None), None);
    assert_eq!(default_content_type(BodyMode::Binary), None);
    assert_eq!(default_content_type(BodyMode::FormData), None);
}

#[test]
fn build_multipart_body_encodes_text_fields() {
    let body = build_multipart_body("name=alice\n# disabled=x\nrole=admin", "BOUNDARY")
        .expect("multipart builds");
    let text = String::from_utf8(body).expect("utf8");
    assert!(text.starts_with("--BOUNDARY\r\n"));
    assert!(text.contains("Content-Disposition: form-data; name=\"name\"\r\n\r\nalice\r\n"));
    assert!(text.contains("Content-Disposition: form-data; name=\"role\"\r\n\r\nadmin\r\n"));
    // Disabled rows are skipped.
    assert!(!text.contains("disabled"));
    // Terminates with the closing boundary.
    assert!(text.ends_with("--BOUNDARY--\r\n"));
}

#[test]
fn auth_extract_and_format_roundtrip() {
    let auth_rows = vec![KeyValueRow::new("Authorization", "Bearer my-token")];
    assert_eq!(extract_auth_type(&auth_rows), "bearer");
    assert_eq!(extract_auth_value(&auth_rows), "my-token");

    let formatted = format_auth("bearer", "my-token");
    assert_eq!(formatted, "Authorization=Bearer my-token");

    let parsed = parse_kv_text(&formatted);
    assert_eq!(extract_auth_type(&parsed), "bearer");
    assert_eq!(extract_auth_value(&parsed), "my-token");
}

#[test]
fn resolve_with_temp_overrides_env_vars() {
    let mut temporary = HashMap::new();
    temporary.insert("TOKEN".into(), "temp-abc".into());
    let mut env_vars = HashMap::new();
    env_vars.insert("TOKEN".into(), "env-xyz".into());

    let result = resolve_with_temp("Bearer {{TOKEN}}", &temporary, &env_vars);
    assert_eq!(result, "Bearer temp-abc");
}

#[test]
fn resolve_with_temp_falls_back_to_env() {
    let temporary = HashMap::new();
    let mut env_vars = HashMap::new();
    env_vars.insert("HOST".into(), "example.com".into());

    let result = resolve_with_temp("http://{{HOST}}/api", &temporary, &env_vars);
    assert_eq!(result, "http://example.com/api");
}

#[test]
fn extract_then_resolve_chains_value() {
    // Mirror the send path: a request `extract`s a value from its response,
    // it is persisted to the environment store, and the next request resolves
    // a template that references it.
    let extracted = script_service::extract_variables(
        "extract token=$.data.token",
        r#"{"data":{"token":"t-42"}}"#,
    );
    assert_eq!(extracted.get("token"), Some(&"t-42".to_string()));

    let store: Vec<ApiVariable> = extracted
        .iter()
        .map(|(k, v)| ApiVariable {
            scope: VariableScope::Environment,
            env_name: "Dev".into(),
            var_key: k.clone(),
            var_value: v.clone(),
            updated_at: String::new(),
        })
        .collect();

    let resolved = variable_service::resolve_text(
        "Bearer {{token}}",
        &HashMap::new(),
        &HashMap::new(),
        &store,
        &HashMap::new(),
        &[],
        &HashMap::new(),
        &[],
    );
    assert_eq!(resolved, "Bearer t-42");
}

#[test]
fn pre_ops_draft_modifies_url_headers_body() {
    let mut draft = script_service::RequestDraft {
        method: "GET".into(),
        url: "/api/v1/users".into(),
        params: HashMap::new(),
        headers: HashMap::new(),
        body: String::new(),
    };
    let temp = script_service::apply_pre_ops(
        &mut draft,
        "set token=abc123\nheader Authorization: Bearer {{token}}\nquery page=1",
    );
    assert_eq!(temp.get("token").unwrap(), "abc123");
    assert_eq!(
        draft.headers.get("Authorization").unwrap(),
        "Bearer {{token}}"
    );
    assert_eq!(draft.params.get("page").unwrap(), "1");
}

#[test]
fn history_persisted_after_send() {
    let store = temp_store();
    let id = store
        .insert_history(
            "tab-send",
            "GET",
            "/api/test",
            200,
            "200 OK",
            r#"{"ok":true}"#,
        )
        .unwrap();
    assert!(id > 0);

    let history = store.list_history("tab-send", 10).unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].method, "GET");
    assert_eq!(history[0].url, "/api/test");
    assert_eq!(history[0].status, 200);
    assert_eq!(history[0].title, "200 OK");
    assert!(history[0].response.contains("ok"));
}

#[test]
fn script_assertion_results_in_response() {
    use crate::script_service;

    let body = r#"{"code":200,"data":{"id":42}}"#;
    let assertions = "status == 200\njson $.code == 200\nbody contains 'data'";
    let results = script_service::run_assertions(assertions, 200, body);
    assert_eq!(results.len(), 3);
    assert!(results.iter().all(|(_, passed)| *passed));

    let results = script_service::run_assertions("status == 404", 200, body);
    assert_eq!(results.len(), 1);
    assert!(!results[0].1);
}

#[test]
fn format_kv_rows_filters_empty_keys() {
    let rows = vec![
        KeyValueRow {
            enabled: true,
            key: "valid".into(),
            value: "yes".into(),
            value_type: String::new(),
            description: String::new(),
        },
        KeyValueRow {
            enabled: true,
            key: String::new(),
            value: "no-key".into(),
            value_type: String::new(),
            description: String::new(),
        },
        KeyValueRow {
            enabled: true,
            key: "also".into(),
            value: "ok".into(),
            value_type: String::new(),
            description: String::new(),
        },
    ];
    let formatted = format_kv_rows(&rows);
    assert!(formatted.contains("valid=yes"));
    assert!(formatted.contains("also=ok"));
    assert!(!formatted.contains("no-key"));
}

#[test]
fn kv_text_roundtrip_preserves_disabled_rows() {
    let rows = vec![
        KeyValueRow {
            enabled: true,
            key: "Accept".into(),
            value: "application/json".into(),
            value_type: String::new(),
            description: String::new(),
        },
        KeyValueRow {
            enabled: false,
            key: "X-Debug".into(),
            value: "1".into(),
            value_type: String::new(),
            description: String::new(),
        },
    ];
    let text = format_kv_rows(&rows);
    assert_eq!(text, "Accept=application/json\n# X-Debug=1");

    let restored = parse_kv_text(&text);
    assert_eq!(restored.len(), 2);
    assert!(restored[0].enabled);
    assert_eq!(restored[0].key, "Accept");
    assert!(!restored[1].enabled);
    assert_eq!(restored[1].key, "X-Debug");
    assert_eq!(restored[1].value, "1");
}

#[test]
fn kv_text_roundtrip_preserves_type_and_description() {
    let rows = vec![KeyValueRow {
        enabled: true,
        key: "page".into(),
        value: "1".into(),
        value_type: "number".into(),
        description: "页码".into(),
    }];
    let text = format_kv_rows(&rows);
    assert_eq!(text, "page=1\tnumber\t页码");

    let restored = parse_kv_text(&text);
    assert_eq!(restored.len(), 1);
    assert_eq!(restored[0].value_type, "number");
    assert_eq!(restored[0].description, "页码");
}

#[test]
fn base64_encode_known_vectors() {
    assert_eq!(base64_encode(b""), "");
    assert_eq!(base64_encode(b"f"), "Zg==");
    assert_eq!(base64_encode(b"fo"), "Zm8=");
    assert_eq!(base64_encode(b"foo"), "Zm9v");
    assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
    assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
    assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    // The canonical Basic-auth example.
    assert_eq!(base64_encode(b"user:pass"), "dXNlcjpwYXNz");
}

#[test]
fn base64_roundtrip_basic_auth() {
    for cred in ["user:pass", "admin:s3cr3t!", "a:", ":b", "用户:密码"] {
        let encoded = base64_encode(cred.as_bytes());
        let decoded = base64_decode(&encoded).expect("valid base64");
        assert_eq!(decoded, cred.as_bytes());
    }
}

#[test]
fn service_create_environment() {
    let store = temp_store();
    let service = service_with_store(store);
    let env = service
        .create_environment("测试环境", "http://test.api.com")
        .unwrap();
    assert_eq!(env.name, "测试环境");
    assert_eq!(env.base_url, "http://test.api.com");
    assert_eq!(env.badge, "测");
}

#[test]
fn service_duplicate_environment() {
    let store = temp_store();
    let service = service_with_store(store);
    // Index 0 is the seeded default environment
    let dup = service.duplicate_environment(0).unwrap();
    assert_eq!(dup.name, "默认环境 副本");
    assert_eq!(dup.base_url, "http://127.0.0.1:8000");
    assert_eq!(dup.variables.len(), 3); // seeded variables copied
}

#[test]
fn service_delete_environment_fails_if_last() {
    let store = temp_store();
    let service = service_with_store(store);
    // Only one seeded env — cannot delete
    let result = service.delete_environment_by_index(0);
    assert!(result.is_err());
    assert!(result.unwrap_err().to_string().contains("至少保留一个环境"));
}

#[test]
fn service_delete_environment_succeeds_with_multiple() {
    let store = temp_store();
    let service = service_with_store(store);
    service
        .create_environment("额外环境", "http://extra.com")
        .unwrap();
    // Now we have 2 envs; delete the second one
    assert!(service.delete_environment_by_index(1).unwrap());
}

#[test]
fn service_save_environment_fields() {
    let store = temp_store();
    let service = service_with_store(store);
    service
        .save_environment_fields(
            0,
            "更新后环境",
            "http://updated.com",
            "KEY1=val1\nKEY2=val2",
            "Authorization=Bearer tok",
        )
        .unwrap();
    let envs = service.list_environments_ui();
    assert_eq!(envs[0].name, "更新后环境");
    assert_eq!(envs[0].base_url, "http://updated.com");
    assert_eq!(envs[0].variables.len(), 2);
    assert_eq!(envs[0].headers.len(), 1);
}

#[test]
fn global_variables_can_be_replaced() {
    let service = service_with_store(temp_store());
    service
        .save_global_variables(&[
            KeyValueRow::new("TOKEN", "first"),
            KeyValueRow::new("HOST", "localhost"),
        ])
        .unwrap();
    service
        .save_global_variables(&[
            KeyValueRow::new("TOKEN", "updated"),
            KeyValueRow::new("", "ignored"),
        ])
        .unwrap();

    let rows = service.list_global_variables();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "TOKEN");
    assert_eq!(rows[0].value, "updated");
}

#[test]
fn environment_export_import_json_roundtrip() {
    let service = service_with_store(temp_store());
    service
        .save_environment_fields(
            0,
            "本地",
            "http://localhost:3000",
            "TOKEN=abc\n# DISABLED=no",
            "Accept=application/json",
        )
        .unwrap();

    let json = service.export_environments_json().unwrap();
    assert!(json.contains("\"version\""));
    assert!(json.contains("localhost:3000"));

    let imported = service_with_store(temp_store());
    let count = imported.import_environments_json(&json).unwrap();
    assert_eq!(count, 1);

    let envs = imported.list_environments_ui();
    assert_eq!(envs.len(), 1);
    assert_eq!(envs[0].name, "本地");
    assert_eq!(envs[0].base_url, "http://localhost:3000");
    assert_eq!(envs[0].variables[0].key, "TOKEN");
    assert!(!envs[0].variables[1].enabled);
    assert_eq!(envs[0].headers[0].key, "Accept");
}

#[test]
fn public_echo_files_import_through_service() {
    let service = service_with_store(temp_store());
    let collection = include_str!("../../examples/postman-echo-scenarios.postman_collection.json");
    let environments = include_str!("../../examples/postman-echo-environments.json");

    let imported = service.import_from_postman(collection).unwrap();
    assert_eq!(imported.len(), 14);
    let groups = service.build_collection_tree().unwrap();
    assert_eq!(groups.len(), 2);
    assert_eq!(groups[0].name, "基础请求");
    assert_eq!(groups[0].requests.len(), 8);
    assert_eq!(groups[1].name, "请求体与方法");
    assert_eq!(groups[1].requests.len(), 6);

    assert_eq!(service.import_environments_json(environments).unwrap(), 1);
    let imported_environments = service.list_environments_ui();
    assert_eq!(imported_environments.len(), 1);
    assert_eq!(
        imported_environments[0].base_url,
        "https://postman-echo.com"
    );
    assert!(
        imported_environments[0]
            .variables
            .iter()
            .any(|variable| variable.key == "SEARCH_TERM" && variable.value == "qingqi")
    );
}

#[test]
fn parse_kv_lines_parses_and_filters() {
    let result = parse_kv_lines("KEY1=val1\n\n# KEY2=val2");
    assert_eq!(result.len(), 2);
    assert_eq!(result[0].1, "KEY1");
    assert_eq!(result[0].2, "val1");
    assert!(result[0].0); // enabled
    assert_eq!(result[1].1, "KEY2");
    assert!(!result[1].0);
}

#[test]
fn detect_body_mode_detects_json() {
    assert_eq!(detect_body_mode(r#"{"key": "value"}"#), "json");
    assert_eq!(detect_body_mode("[1, 2, 3]"), "json");
    assert_eq!(detect_body_mode("  {\"a\":1}  "), "json");
    assert_eq!(detect_body_mode(""), "none");
    assert_eq!(detect_body_mode("   "), "none");
    assert_eq!(detect_body_mode("plain text body"), "text");
    assert_eq!(detect_body_mode("key=value&foo=bar"), "text");
}

#[test]
fn format_auth_for_input_unknown_type_uppercases_key() {
    let text = format_auth_for_input("oauth2", "tok");
    assert_eq!(text, "OAUTH2=tok");
}

// ── Query parameter encoding regression tests (FIX-016) ──

/// Verify that special characters in query keys/values are percent-encoded
/// and survive a round-trip through `Url::parse`. Compares parsed query
/// pairs rather than fragile strings.
#[test]
fn query_params_special_chars_roundtrip() {
    let cases = vec![
        ("a b", "space in key"),
        ("a&b", "ampersand in key"),
        ("key", "x=y"),
        ("key", "中文"),
        ("key", "+%#?"),
        ("key", ""),
    ];
    for (raw_key, raw_value) in cases {
        let base = "https://example.com/path";
        let encoded = append_query_params(base, &[(raw_key.to_string(), raw_value.to_string())]);
        let parsed = Url::parse(&encoded).expect("encoded URL is valid");
        let pairs: Vec<_> = parsed.query_pairs().collect();
        assert_eq!(
            pairs.len(),
            1,
            "single pair for ({raw_key}, {raw_value}): {encoded}"
        );
        assert_eq!(pairs[0].0, raw_key, "key roundtrip for {raw_key}");
        assert_eq!(pairs[0].1, raw_value, "value roundtrip for {raw_value}");
    }
}

/// Multiple query params each with special characters must all survive
/// encoding without merging or losing any.
#[test]
fn query_params_multiple_special_pairs() {
    let params: Vec<(String, String)> = vec![
        ("filter".to_string(), "a&b".to_string()),
        ("q".to_string(), "hello world".to_string()),
        ("expr".to_string(), "x=y".to_string()),
    ];
    let encoded = append_query_params("https://api.test/search", &params);
    let parsed = Url::parse(&encoded).expect("valid url");
    let pairs: Vec<_> = parsed.query_pairs().collect();
    assert_eq!(pairs.len(), 3);
    assert_eq!(pairs[0], ("filter".into(), "a&b".into()));
    assert_eq!(pairs[1], ("q".into(), "hello world".into()));
    assert_eq!(pairs[2], ("expr".into(), "x=y".into()));
}

#[test]
fn request_url_split_and_compose_preserves_duplicates_and_fragment() {
    let (base, rows) = split_request_url("/search?q=a+b&q=%E4%B8%AD%E6%96%87&empty=#part");
    assert_eq!(base, "/search#part");
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0].value, "a b");
    assert_eq!(rows[1].value, "中文");
    assert_eq!(
        compose_request_url(&base, &rows),
        "/search?q=a+b&q=%E4%B8%AD%E6%96%87&empty=#part"
    );
}

#[test]
fn path_parameter_extraction_ignores_template_variables() {
    assert_eq!(
        extract_path_parameter_names("/{{HOST}}/users/{id}/:section?x=1"),
        vec![String::from("id"), String::from("section")]
    );
}

#[test]
fn request_path_replaces_named_parameters_and_validates_missing_values() {
    let mut request = ApiRequest {
        node_id: String::new(),
        title: String::from("path"),
        method: HttpMethod::Get,
        path: String::from("/users/{id}/:section"),
        params: Vec::new(),
        path_rows: vec![
            KeyValueRow::new("id", "a b"),
            KeyValueRow::new("section", "detail"),
        ],
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("path"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    assert_eq!(
        request_path_with_segments(&request, str::to_string).unwrap(),
        "/users/a%20b/detail"
    );
    request.path_rows[0].enabled = false;
    assert!(
        request_path_with_segments(&request, str::to_string)
            .unwrap_err()
            .to_string()
            .contains("id")
    );
}

/// Query-located auth must go through the same encoding path as regular
/// params so `&`/`=` in the value don't corrupt the URL.
#[test]
fn code_snippet_query_auth_encoded() {
    let environment = ApiEnvironment {
        name: "T".into(),
        badge: "T".into(),
        color: 0,
        base_url: "https://h.example.com".into(),
        variables: Vec::new(),
        headers: Vec::new(),
    };
    let mut apikey = KeyValueRow::new("sig", "a=b&c");
    apikey.description = "query".into();
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Get,
        path: "/endpoint".into(),
        params: vec![KeyValueRow::new("normal", "v")],
        path_rows: Vec::new(),
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: vec![apikey],
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    let curl = code_snippet(&environment, &request, crate::code_gen::CodeLanguage::Curl);
    let url_str = curl
        .lines()
        .find_map(|line| {
            let trimmed = line.trim();
            let inner = trimmed.strip_prefix("\"")?.strip_suffix("\"")?;
            Some(inner.to_string())
        })
        .expect("url line in snippet");
    let parsed = Url::parse(&url_str).expect("valid url in snippet");
    let sig = parsed
        .query_pairs()
        .find(|(k, _)| k == "sig")
        .map(|(_, v)| v.to_string())
        .expect("sig param present");
    assert_eq!(sig, "a=b&c");
}

/// form_urlencoded body must encode special characters, including `&`,
/// `=`, spaces, and non-ASCII bytes.
#[test]
fn build_form_urlencoded_encodes_special_chars() {
    let body =
        build_form_urlencoded_body("name=alice bob\nfilter=a&b\nexpr=x=y\nemoji=中文\nempty=");
    let parsed: Vec<(String, String)> = url::form_urlencoded::parse(body.as_bytes())
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    assert_eq!(parsed.len(), 5);
    assert_eq!(parsed[0], ("name".into(), "alice bob".into()));
    assert_eq!(parsed[1], ("filter".into(), "a&b".into()));
    assert_eq!(parsed[2], ("expr".into(), "x=y".into()));
    assert_eq!(parsed[3], ("emoji".into(), "中文".into()));
    assert_eq!(parsed[4], ("empty".into(), "".into()));
}

/// build_final_url must encode query params via the structured API and
/// round-trip cleanly through `Url`.
#[test]
fn build_final_url_encodes_query_params() {
    let environment = ApiEnvironment {
        name: "T".into(),
        badge: "T".into(),
        color: 0,
        base_url: "https://api.example.com".into(),
        variables: Vec::new(),
        headers: Vec::new(),
    };
    let request = ApiRequest {
        node_id: String::new(),
        title: "t".into(),
        method: HttpMethod::Get,
        path: "/search".into(),
        params: vec![
            KeyValueRow::new("q", "a b"),
            KeyValueRow::new("filter", "x=y"),
            KeyValueRow::new("tag", "中文"),
        ],
        path_rows: Vec::new(),
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    let url = build_final_url(&environment, &request);
    let parsed = Url::parse(&url).expect("valid url");
    assert_eq!(parsed.path(), "/search");
    let pairs: Vec<_> = parsed.query_pairs().collect();
    assert_eq!(pairs.len(), 3);
    assert_eq!(pairs[0], ("q".into(), "a b".into()));
    assert_eq!(pairs[1], ("filter".into(), "x=y".into()));
    assert_eq!(pairs[2], ("tag".into(), "中文".into()));
}

// ── URL sync edge cases ──

#[test]
fn url_sync_preserves_fragment_only() {
    let (base, rows) = split_request_url("/api/users#section-1");
    assert_eq!(base, "/api/users#section-1");
    assert!(rows.is_empty());
    let composed = compose_request_url(&base, &rows);
    assert_eq!(composed, "/api/users#section-1");
}

#[test]
fn url_sync_preserves_empty_query_value() {
    let (base, rows) = split_request_url("/api/search?q=&page=1");
    assert_eq!(base, "/api/search");
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].key, "q");
    assert_eq!(rows[0].value, "");
    assert_eq!(rows[1].key, "page");
    assert_eq!(rows[1].value, "1");
    let composed = compose_request_url(&base, &rows);
    assert_eq!(composed, "/api/search?q=&page=1");
}

#[test]
fn url_sync_handles_relative_url_with_query() {
    let (base, rows) = split_request_url("api/v2/items?category=books&sort=asc");
    assert_eq!(base, "api/v2/items");
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].key, "category");
    assert_eq!(rows[0].value, "books");
}

#[test]
fn url_sync_handles_duplicate_query_keys() {
    let (base, rows) = split_request_url("/api/filter?tag=a&tag=b&tag=c");
    assert_eq!(base, "/api/filter");
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0].value, "a");
    assert_eq!(rows[1].value, "b");
    assert_eq!(rows[2].value, "c");
    let composed = compose_request_url(&base, &rows);
    assert_eq!(composed, "/api/filter?tag=a&tag=b&tag=c");
}

#[test]
fn merge_url_query_rows_preserves_disabled_rows() {
    let existing = vec![
        KeyValueRow::new("a", "old"),
        KeyValueRow {
            enabled: false,
            key: "b".into(),
            value: "disabled".into(),
            value_type: String::new(),
            description: String::new(),
        },
    ];
    let parsed = vec![KeyValueRow::new("a", "new"), KeyValueRow::new("c", "added")];
    let merged = merge_url_query_rows(&existing, parsed);
    // a should be updated to new value, b should remain disabled, c added
    assert_eq!(merged.len(), 3);
    assert!(merged.iter().any(|r| r.key == "a" && r.value == "new"));
    assert!(merged.iter().any(|r| r.key == "b" && !r.enabled));
    assert!(merged.iter().any(|r| r.key == "c" && r.value == "added"));
}

// ── Path parameter edge cases ──

#[test]
fn path_param_missing_blocks_send() {
    let request = ApiRequest {
        node_id: String::new(),
        title: String::from("test"),
        method: HttpMethod::Get,
        path: String::from("/users/{id}"),
        params: Vec::new(),
        path_rows: vec![KeyValueRow {
            enabled: true,
            key: "id".into(),
            value: String::new(),
            value_type: String::new(),
            description: String::new(),
        }],
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    let err = request_path_with_segments(&request, str::to_string).unwrap_err();
    assert!(err.to_string().contains("id"));
}

#[test]
fn path_param_disabled_blocks_send() {
    let request = ApiRequest {
        node_id: String::new(),
        title: String::from("test"),
        method: HttpMethod::Get,
        path: String::from("/users/{id}/posts/{post_id}"),
        params: Vec::new(),
        path_rows: vec![
            KeyValueRow::new("id", "123"),
            KeyValueRow {
                enabled: false,
                key: "post_id".into(),
                value: "456".into(),
                value_type: String::new(),
                description: String::new(),
            },
        ],
        body: String::new(),
        body_mode: BodyMode::None,
        body_payloads: RequestBody::default(),
        editor_tab: String::from("params"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    let err = request_path_with_segments(&request, str::to_string).unwrap_err();
    assert!(err.to_string().contains("post_id"));
}

#[test]
fn path_param_ignores_double_braces_as_variable() {
    let names = extract_path_parameter_names("/api/{{HOST}}/{env}/:version");
    assert_eq!(names, vec!["env", "version"]);
}

// ── Request panel ratio default ──

#[test]
fn request_panel_ratio_default_is_40_percent() {
    let service = service_with_store(temp_store());
    let ratio = service.load_request_panel_ratio();
    assert!((ratio - 0.4).abs() < f32::EPSILON);
}

// ── cURL import populates structured body ──

#[test]
fn curl_import_form_data_populates_structured_body() {
    let service = service_with_store(temp_store());
    let curl =
        "curl -X POST https://api.example.com/upload -F 'file=@/tmp/test.png' -F 'title=demo'";
    let node = service.import_from_curl(curl).expect("import cURL");
    let snapshot = &node.request;
    assert_eq!(snapshot.body_mode, "formdata");
    assert_eq!(snapshot.body_payloads.form_data.len(), 2);
    assert_eq!(snapshot.body_payloads.form_data[0].key, "file");
    assert_eq!(snapshot.body_payloads.form_data[0].value, "@/tmp/test.png");
    assert_eq!(snapshot.body_payloads.form_data[1].key, "title");
    assert_eq!(snapshot.body_payloads.form_data[1].value, "demo");
}

#[test]
fn curl_import_json_body_populates_structured_json() {
    let service = service_with_store(temp_store());
    let curl = r#"curl -X POST https://api.example.com/users -H 'Content-Type: application/json' -d '{"name":"alice"}'"#;
    let node = service.import_from_curl(curl).expect("import cURL");
    let snapshot = &node.request;
    assert_eq!(snapshot.body_mode, "json");
    assert_eq!(snapshot.body_payloads.json, r#"{"name":"alice"}"#);
}

// ── Per-request editor tab and body mode ──

#[test]
fn per_request_editor_tab_restored_on_reload() {
    let service = service_with_store(temp_store());
    let node = service
        .create_endpoint(None, "test", "GET", "/api/test")
        .expect("create endpoint");

    // Update the endpoint with body tab and JSON body mode
    let mut request = ApiRequest {
        node_id: node.id.clone(),
        title: "test".into(),
        method: HttpMethod::Get,
        path: "/api/test".into(),
        params: Vec::new(),
        path_rows: Vec::new(),
        body: String::new(),
        body_mode: BodyMode::Json,
        body_payloads: RequestBody {
            json: r#"{"key":"value"}"#.into(),
            ..Default::default()
        },
        editor_tab: String::from("body"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };
    service
        .persist_endpoint_snapshot("test", "GET", "/api/test", &request)
        .expect("persist");

    // Reload and verify
    let groups = service.build_collection_tree().expect("build tree");
    let reloaded = &groups[0].requests[0];
    assert_eq!(reloaded.editor_tab, "body");
    assert_eq!(reloaded.body_mode, BodyMode::Json);
    assert_eq!(reloaded.body_payloads.json, r#"{"key":"value"}"#);

    // Switch to params tab and verify it persists differently
    request.editor_tab = String::from("params");
    request.body_mode = BodyMode::Text;
    request.body_payloads.text = "plain".into();
    service
        .persist_endpoint_snapshot("test", "GET", "/api/test", &request)
        .expect("persist");

    let groups = service.build_collection_tree().expect("build tree");
    let reloaded = &groups[0].requests[0];
    assert_eq!(reloaded.editor_tab, "params");
    assert_eq!(reloaded.body_mode, BodyMode::Text);
    assert_eq!(reloaded.body_payloads.text, "plain");
    // JSON content should still be preserved from earlier
    assert_eq!(reloaded.body_payloads.json, r#"{"key":"value"}"#);
}

// ── response_tab persistence (PluginDictStore) ──

#[test]
fn response_tab_has_all_variants() {
    let tabs = [
        (ResponseTab::Body, "body"),
        (ResponseTab::Cookies, "cookies"),
        (ResponseTab::Headers, "headers"),
        (ResponseTab::Request, "request"),
        (ResponseTab::Curl, "curl"),
        (ResponseTab::Logs, "logs"),
        (ResponseTab::History, "history"),
        (ResponseTab::Code, "code"),
    ];
    for (tab, expected) in tabs {
        assert_eq!(tab.as_str(), expected);
        assert_eq!(ResponseTab::from_db(expected), tab);
    }
}

// ── Body mode roundtrip ──

#[test]
fn body_mode_roundtrip_all_variants() {
    for mode in BodyMode::all() {
        let s = mode.as_str();
        assert_eq!(
            BodyMode::from_db(s),
            mode,
            "roundtrip failed for {:?}",
            mode
        );
    }
}

// ── Send only reads active body mode ──

#[test]
fn send_ignores_inactive_body_modes() {
    let mut request = ApiRequest {
        node_id: String::new(),
        title: String::from("test"),
        method: HttpMethod::Post,
        path: String::from("/api/test"),
        params: Vec::new(),
        path_rows: Vec::new(),
        body: String::new(),
        body_mode: BodyMode::Json,
        body_payloads: RequestBody {
            json: r#"{"active":true}"#.into(),
            text: "should not be sent".into(),
            xml: "<inactive/>".into(),
            binary_path: "/tmp/ignored.bin".into(),
            urlencoded: vec![KeyValueRow::new("x", "should-not-send")],
            form_data: vec![KeyValueRow::new("f", "should-not-send")],
        },
        editor_tab: String::from("body"),
        headers: Vec::new(),
        cookies: Vec::new(),
        auth: Vec::new(),
        pre_ops: String::new(),
        post_ops: String::new(),
        scenarios: Vec::new(),
    };

    // Verify active_body_text returns only the active mode
    request.body_mode = BodyMode::Json;
    assert_eq!(request.active_body_text(), r#"{"active":true}"#);

    request.body_mode = BodyMode::Text;
    assert_eq!(request.active_body_text(), "should not be sent");

    request.body_mode = BodyMode::Xml;
    assert_eq!(request.active_body_text(), "<inactive/>");

    request.body_mode = BodyMode::None;
    assert!(request.active_body_text().is_empty());
}
