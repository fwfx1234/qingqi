//! 请求体构造：dump、curl 预览、form、multipart 与变量替换。

use std::collections::HashMap;

use anyhow::Result;
use serde_json::Value;

use crate::model::{
    ApiEnvironment, BodyMode, HttpMethod,
};
use crate::variable_service;

use super::*;

pub(crate) fn build_request_dump(
    url: &str,
    method: HttpMethod,
    headers: &[String],
    body: &str,
) -> String {
    let mut dump = format!("{} {}\n", method.label(), url);
    for header in headers {
        dump.push_str(header);
        dump.push('\n');
    }
    if !body.is_empty() {
        dump.push('\n');
        dump.push_str(body);
    }
    dump
}

pub(crate) fn build_curl_preview(
    url: &str,
    method: HttpMethod,
    headers: &[String],
    body: &str,
) -> String {
    let mut preview = format!("curl -X {} '{}'", method.label(), url);
    for header in headers {
        preview.push_str(&format!(" \\\n  -H '{}'", header.replace('\'', "\\'")));
    }
    if !body.is_empty() {
        preview.push_str(&format!(
            " \\\n  --data-raw '{}'",
            body.replace('\'', "\\'")
        ));
    }
    preview
}

pub(crate) fn build_form_urlencoded_body(raw_body: &str) -> String {
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    for (enabled, key, value) in parse_kv_lines(raw_body) {
        if enabled && !key.trim().is_empty() {
            serializer.append_pair(key.trim(), value.trim());
        }
    }
    serializer.finish()
}

pub(crate) fn default_content_type(mode: BodyMode) -> Option<&'static str> {
    match mode {
        BodyMode::Json => Some("application/json"),
        BodyMode::Xml => Some("application/xml"),
        BodyMode::FormUrlEncoded => Some("application/x-www-form-urlencoded"),
        BodyMode::Text => Some("text/plain; charset=utf-8"),
        BodyMode::FormData | BodyMode::Binary | BodyMode::None => None,
    }
}

/// Fixed multipart boundary. reqwest is built without the `multipart` feature,
/// so the `multipart/form-data` body is assembled by hand.
pub(crate) const MULTIPART_BOUNDARY: &str = "----QingqiFormBoundary7MA4YWxkTrZu0gW";

/// Detect MIME type from file bytes (magic bytes) with extension fallback.
pub(crate) fn detect_file_mime_type(bytes: &[u8], path: &str) -> String {
    if let Some(kind) = infer::get(bytes) {
        return kind.mime_type().to_string();
    }
    mime_guess::from_path(path)
        .first()
        .map(|m| m.to_string())
        .unwrap_or_else(|| "application/octet-stream".to_string())
}

/// Build a `multipart/form-data` body from `key=value` lines. A value of the
/// form `@<path>` is sent as a file part (the file is read here); other values
/// are plain text fields. Lines starting with `#` are skipped (disabled).
pub(crate) fn build_multipart_body(raw_body: &str, boundary: &str) -> Result<Vec<u8>> {
    let mut out: Vec<u8> = Vec::new();
    for line in raw_body.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = line
            .split_once('=')
            .map(|(k, v)| (k.trim(), v.trim()))
            .unwrap_or((line, ""));
        if key.is_empty() {
            continue;
        }
        out.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        if let Some(path) = value.strip_prefix('@') {
            let path = path.trim();
            let bytes =
                std::fs::read(path).map_err(|e| anyhow!("读取表单文件失败 ({path}): {e}"))?;
            let filename = std::path::Path::new(path)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("file");
            let content_type = detect_file_mime_type(&bytes, path);
            out.extend_from_slice(
                format!(
                    "Content-Disposition: form-data; name=\"{key}\"; filename=\"{filename}\"\r\n"
                )
                .as_bytes(),
            );
            out.extend_from_slice(format!("Content-Type: {content_type}\r\n\r\n").as_bytes());
            out.extend_from_slice(&bytes);
            out.extend_from_slice(b"\r\n");
        } else {
            out.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{key}\"\r\n\r\n").as_bytes(),
            );
            out.extend_from_slice(value.as_bytes());
            out.extend_from_slice(b"\r\n");
        }
    }
    out.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    Ok(out)
}

/// Check if a response Content-Type indicates binary data that should be
/// read as raw bytes (not converted to UTF-8 text).
pub(crate) fn is_binary_response_content_type(content_type: &str) -> bool {
    let ct = content_type.to_ascii_lowercase();
    let ct = ct.split(';').next().unwrap_or("").trim();
    ct.starts_with("image/")
        || ct.starts_with("audio/")
        || ct.starts_with("video/")
        || ct.starts_with("font/")
        || ct == "application/octet-stream"
        || ct == "application/pdf"
        || ct == "application/zip"
        || ct == "application/gzip"
        || ct == "application/x-gzip"
        || ct == "application/vnd.apache.parquet"
        || ct.starts_with("application/vnd.")
        || ct.starts_with("application/x-")
}

pub(crate) fn prettify_body(body: &str) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    serde_json::from_str::<Value>(trimmed)
        .and_then(|value| serde_json::to_string_pretty(&value))
        .unwrap_or_else(|_| body.to_string())
}

pub(crate) fn substitute_vars(text: &str, environment: &ApiEnvironment) -> String {
    let env_vars: HashMap<String, String> = environment
        .variables
        .iter()
        .filter(|row| row.enabled && !row.key.trim().is_empty())
        .map(|row| (row.key.trim().to_string(), row.value.trim().to_string()))
        .collect();
    variable_service::resolve_text(
        text,
        &HashMap::new(),
        &env_vars,
        &[],
        &HashMap::new(),
        &[],
        &HashMap::new(),
        &[],
    )
}

pub fn detect_body_mode(body: &str) -> &'static str {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return "none";
    }
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        return "json";
    }
    "text"
}
