//! 单次 HTTP 请求执行与代码片段生成。

use std::collections::HashMap;

use anyhow::Result;

use crate::model::{
    ApiEnvironment, ApiRequest, BodyMode,
    KeyValueRow,
};
use crate::variable_service;

use super::*;

pub(crate) fn perform_request(
    environment: &ApiEnvironment,
    request: &ApiRequest,
    pre_ops_text: &str,
    env_store: &[ApiVariable],
    module_store: &[ApiVariable],
    global_store: &[ApiVariable],
) -> Result<ApiResponse> {
    let request_path = request_path_with_segments(request, |value| value.to_string())?;
    let mut draft = script_service::RequestDraft {
        method: request.method.label().to_string(),
        url: request_path,
        params: request
            .params
            .iter()
            .filter(|r| r.enabled && !r.key.is_empty())
            .map(|r| (r.key.clone(), r.value.clone()))
            .collect(),
        headers: request
            .headers
            .iter()
            .filter(|r| r.enabled && !r.key.is_empty())
            .map(|r| (r.key.clone(), r.value.clone()))
            .collect(),
        body: request.body.clone(),
    };
    let temporary = script_service::apply_pre_ops(&mut draft, pre_ops_text);

    let env_vars: HashMap<String, String> = environment
        .variables
        .iter()
        .filter(|row| row.enabled && !row.key.trim().is_empty())
        .map(|row| (row.key.trim().to_string(), row.value.trim().to_string()))
        .collect();

    // Resolve `{{var}}` / `${var}` through the full precedence chain: pre-ops
    // temporaries → inline env vars → env/module/global persisted stores. The
    // persisted stores are what make request chaining work (a value `extract`ed
    // by an earlier request is read back here).
    let resolve = |text: &str| -> String {
        variable_service::resolve_text(
            text,
            &temporary,
            &env_vars,
            env_store,
            &HashMap::new(),
            module_store,
            &HashMap::new(),
            global_store,
        )
    };

    // Split auth into header- and query-based contributions. API keys placed
    // in the query string are appended to the params; everything else (Bearer,
    // Basic, header API keys) becomes a request header.
    let mut auth_headers: Vec<(String, String)> = Vec::new();
    let mut auth_query: Vec<(String, String)> = Vec::new();
    for r in &request.auth {
        if !r.enabled || r.key.trim().is_empty() {
            continue;
        }
        let k = r.key.trim().to_string();
        let v = resolve(r.value.trim());
        if r.description.trim().eq_ignore_ascii_case("query") {
            auth_query.push((k, v));
        } else {
            auth_headers.push((k, v));
        }
    }

    let resolved_url = resolve(&draft.url);
    let mut resolved_params: Vec<(String, String)> = draft
        .params
        .iter()
        .filter(|(_, v)| !v.trim().is_empty())
        .map(|(k, v)| (resolve(k), resolve(v)))
        .collect();
    for (k, v) in &auth_query {
        resolved_params.push((k.clone(), v.clone()));
    }

    let base_url = if resolved_url.starts_with("http://") || resolved_url.starts_with("https://") {
        resolved_url.clone()
    } else {
        let base = environment.base_url.trim().trim_end_matches('/');
        let route = if resolved_url.starts_with('/') {
            resolved_url.clone()
        } else {
            format!("/{resolved_url}")
        };
        format!("{base}{route}")
    };
    let url = if resolved_params.is_empty() {
        base_url
    } else {
        append_query_params(&base_url, &resolved_params)
    };

    let allows_body = request.method.allows_body();
    let raw_body = if allows_body {
        resolve(&draft.body)
    } else {
        String::new()
    };

    // Collect the effective request headers (resolved) once, so the real
    // request, the cURL preview and the request dump all stay in sync.
    let mut headers: Vec<(String, String)> = Vec::new();
    for (k, v) in &draft.headers {
        if k.trim().is_empty() {
            continue;
        }
        headers.push((k.trim().to_string(), resolve(v)));
    }
    for (k, v) in &auth_headers {
        headers.push((k.clone(), v.clone()));
    }
    let cookie_pairs: Vec<String> = request
        .cookies
        .iter()
        .filter(|r| r.enabled && !r.key.trim().is_empty())
        .map(|r| format!("{}={}", r.key.trim(), resolve(r.value.trim())))
        .collect();
    if !cookie_pairs.is_empty() {
        headers.push(("Cookie".to_string(), cookie_pairs.join("; ")));
    }
    for r in &environment.headers {
        if !r.enabled || r.key.trim().is_empty() {
            continue;
        }
        headers.push((r.key.trim().to_string(), resolve(&r.value)));
    }

    // Auto Content-Type based on the body mode, unless the user set one.
    let has_content_type = headers
        .iter()
        .any(|(k, _)| k.eq_ignore_ascii_case("content-type"));
    if allows_body && !raw_body.is_empty() && !has_content_type {
        if request.body_mode == BodyMode::FormData {
            headers.push((
                "Content-Type".to_string(),
                format!("multipart/form-data; boundary={MULTIPART_BOUNDARY}"),
            ));
        } else if let Some(ct) = default_content_type(request.body_mode) {
            headers.push(("Content-Type".to_string(), ct.to_string()));
        }
    }

    // Resolve the outgoing body bytes. Binary mode treats the text as a path;
    // FormData assembles a multipart body by hand.
    let body_bytes: Vec<u8> = if !allows_body || raw_body.is_empty() {
        Vec::new()
    } else if request.body_mode == BodyMode::Binary {
        std::fs::read(raw_body.trim())
            .map_err(|e| anyhow!("读取二进制文件失败 ({}): {e}", raw_body.trim()))?
    } else if request.body_mode == BodyMode::FormData {
        build_multipart_body(&raw_body, MULTIPART_BOUNDARY)?
    } else if request.body_mode == BodyMode::FormUrlEncoded {
        build_form_urlencoded_body(&raw_body).into_bytes()
    } else {
        raw_body.clone().into_bytes()
    };

    // Build cURL preview and request dump from the same resolved headers/body.
    let body_preview = match request.body_mode {
        BodyMode::Binary if !raw_body.is_empty() => format!("<二进制文件: {}>", raw_body.trim()),
        BodyMode::FormUrlEncoded => String::from_utf8_lossy(&body_bytes).into_owned(),
        _ => raw_body.clone(),
    };
    let header_lines: Vec<String> = headers.iter().map(|(k, v)| format!("{k}: {v}")).collect();
    let curl_preview = build_curl_preview(&url, request.method, &header_lines, &body_preview);
    let request_dump = build_request_dump(&url, request.method, &header_lines, &body_preview);

    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .connect_timeout(std::time::Duration::from_secs(10))
        .build()?;

    let method = reqwest::Method::from_bytes(request.method.label().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let mut req = client.request(method, &url);

    for (k, v) in &headers {
        if let Ok(name) = reqwest::header::HeaderName::from_bytes(k.as_bytes()) {
            if let Ok(value) = reqwest::header::HeaderValue::from_str(v) {
                req = req.header(name, value);
            }
        }
    }

    if !body_bytes.is_empty() {
        req = req.body(body_bytes);
    }

    let started = Instant::now();
    let resp = req.send()?;
    let duration_ms = started.elapsed().as_millis();

    let status_code = resp.status().as_u16();
    let status_line = format!(
        "HTTP/1.1 {} {}",
        status_code,
        resp.status().canonical_reason().unwrap_or("")
    );

    let mut headers_text = status_line.clone();
    headers_text.push('\n');
    let mut cookies_text = String::new();
    let mut content_type = String::new();
    for (key, value) in resp.headers() {
        let value_str = value.to_str().unwrap_or("");
        headers_text.push_str(&format!("{key}: {value_str}\n"));
        if key.as_str().eq_ignore_ascii_case("set-cookie") {
            cookies_text.push_str(value_str);
            cookies_text.push('\n');
        }
        if key.as_str().eq_ignore_ascii_case("content-type") {
            content_type = value_str.to_string();
        }
    }

    // For binary content types, read raw bytes to preserve data integrity.
    // For text content types, read as text directly.
    let is_binary = is_binary_response_content_type(&content_type);
    let (resp_body, body_bytes) = if is_binary {
        let bytes = resp.bytes()?.to_vec();
        let text = String::from_utf8_lossy(&bytes).into_owned();
        (text, Some(bytes))
    } else {
        let text = resp.text()?;
        (text, None)
    };
    let size_bytes = if body_bytes.is_some() {
        body_bytes.as_ref().map(|b| b.len()).unwrap_or(0)
    } else {
        resp_body.len()
    };

    Ok(ApiResponse {
        status_line: status_line.clone(),
        status_code,
        duration_ms,
        size_bytes,
        body: prettify_body(&resp_body),
        headers: headers_text,
        cookies: cookies_text,
        content_type,
        request_dump,
        curl: curl_preview,
        logs: vec![
            format!("发送 {} {}", request.method.label(), url),
            format!("响应 {}", status_line),
            format!("耗时 {} ms", duration_ms),
        ],
        assertion_results: Vec::new(),
        body_bytes,
    })
}

/// Build a runnable code snippet for the request in the given language.
/// Mirrors the real send path: the URL carries path + query params (and any
/// query-located auth), headers carry request + environment + header-located
/// auth + a combined `Cookie` line, and form bodies are split into `form_data`.
pub fn code_snippet(
    environment: &ApiEnvironment,
    request: &ApiRequest,
    lang: crate::code_gen::CodeLanguage,
) -> String {
    let url = build_final_url(environment, request);
    let query_auth: Vec<(String, String)> = request
        .auth
        .iter()
        .filter(|r| r.enabled && r.description == "query" && !r.key.trim().is_empty())
        .map(|r| (r.key.trim().to_string(), r.value.trim().to_string()))
        .collect();
    let url = if query_auth.is_empty() {
        url
    } else {
        append_query_params(&url, &query_auth)
    };

    let mut headers: Vec<KeyValueRow> = request
        .headers
        .iter()
        .filter(|r| r.enabled && !r.key.trim().is_empty())
        .cloned()
        .collect();
    for r in &request.auth {
        if r.enabled && r.description != "query" && !r.key.trim().is_empty() {
            headers.push(r.clone());
        }
    }
    for r in &environment.headers {
        if r.enabled && !r.key.trim().is_empty() {
            headers.push(r.clone());
        }
    }
    let cookie_pairs: Vec<String> = request
        .cookies
        .iter()
        .filter(|r| r.enabled && !r.key.trim().is_empty())
        .map(|r| format!("{}={}", r.key.trim(), r.value.trim()))
        .collect();
    if !cookie_pairs.is_empty() {
        headers.push(KeyValueRow::new("Cookie", cookie_pairs.join("; ")));
    }

    let form_data = if matches!(
        request.body_mode,
        BodyMode::FormData | BodyMode::FormUrlEncoded
    ) {
        parse_kv_text(&request.body)
    } else {
        Vec::new()
    };

    let code_req = crate::code_gen::CodeGenRequest {
        method: request.method.label().to_string(),
        url,
        headers,
        body: request.body.clone(),
        body_mode: request.body_mode,
        form_data,
    };
    crate::code_gen::generate(lang, &code_req)
}
