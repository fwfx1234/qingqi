//! cURL 命令解析（设计稿 s22）：把开发者粘来的命令拆成结构化请求。
//!
//! 从 GPUI `qingqi-feature-api-debugger/src/curl_parser.rs` 平移，去掉 `KeyValueRow`
//! 与 `BodyMode` 依赖，改为直接产出可序列化的 JSON，TSX 只做展示与导入。

use crate::Outcome;
use serde::Serialize;

/// 一次 cURL 解析的结果：`ok` 为假时看 `error`，否则 `data` 是 `ParsedCurl` 的 JSON。

/// cURL 解析能力。插件通过 `qingqi.engines.api.parseCurl` 使用。
pub struct Curl;

impl Curl {
    /// 解析一段 cURL 命令；命令里可以有换行续接符与任意引号风格。
    /// 失败（没找到 URL / 命令为空）时 `ok=false`，`error` 给中文原因。
    pub fn parse(command: String) -> Outcome {
        match parse(&command) {
            Ok(parsed) => match serde_json::to_string(&parsed) {
                Ok(data) => Outcome { ok: true, error: String::new(), data },
                Err(error) => Outcome { ok: false, error: format!("序列化失败：{error}"), data: String::new() },
            },
            Err(error) => Outcome { ok: false, error, data: String::new() },
        }
    }
}

/// 一条请求头 / 表单字段 / Cookie。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Pair {
    /// 键名。
    pub key: String,
    /// 键值。
    pub value: String,
}

/// 解析结果。
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ParsedCurl {
    /// HTTP 方法；没写 `-X` 时按有没有 body 推断 GET / POST。
    pub method: String,
    /// 目标地址。
    pub url: String,
    /// 路径部分，用于「解析成功：POST /v1/orders」这类反馈。
    pub path: String,
    /// 请求头。
    pub headers: Vec<Pair>,
    /// 请求体原文；`-F` 时为各字段拼成的可读文本。
    pub body: String,
    /// 请求体形态：`none` / `text` / `json` / `form` / `binary`。
    pub body_mode: String,
    /// 鉴权方式：`none` / `basic` / `bearer`（从 `Authorization` 头反推）。
    pub auth_type: String,
    /// 鉴权值：basic 为 `user:pass`，bearer 为 token。
    pub auth_value: String,
    /// Cookie 键值。
    pub cookies: Vec<Pair>,
    /// 命令里出现的 `{{变量}}` 名称，按出现顺序去重。
    pub variables: Vec<String>,
}

/// 解析失败原因。
pub type CurlError = String;

/// 把命令切成 token：处理引号、转义与行续接符。
fn tokenize(input: &str) -> Vec<String> {
    let chars: Vec<char> = input.chars().collect();
    let len = chars.len();
    let mut tokens = Vec::new();
    let mut i = 0;

    while i < len {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }
        // 行续接符 `\` + 换行
        if chars[i] == '\\' && i + 1 < len && (chars[i + 1] == '\n' || chars[i + 1] == '\r') {
            i += 2;
            if i < len && chars[i - 1] == '\r' && chars[i] == '\n' {
                i += 1;
            }
            continue;
        }
        // 引号字符串
        if chars[i] == '"' || chars[i] == '\'' {
            let quote = chars[i];
            i += 1;
            let mut value = String::new();
            while i < len && chars[i] != quote {
                if chars[i] == '\\' && i + 1 < len {
                    i += 1;
                    value.push(chars[i]);
                } else {
                    value.push(chars[i]);
                }
                i += 1;
            }
            if i < len {
                i += 1;
            }
            tokens.push(value);
            continue;
        }
        // 普通 token
        let mut value = String::new();
        while i < len && !chars[i].is_whitespace() && chars[i] != '"' && chars[i] != '\'' {
            value.push(chars[i]);
            i += 1;
        }
        tokens.push(value);
    }
    tokens
}

/// `Key: Value` → 键值对；冒号后可无空格。
fn parse_header(raw: &str) -> Option<Pair> {
    let text = raw.trim();
    let (key, value) = match text.split_once(':') {
        Some((key, value)) => (key.trim(), value.trim()),
        None => return None,
    };
    if key.is_empty() {
        return None;
    }
    Some(Pair { key: key.to_string(), value: value.to_string() })
}

/// `key=value` / `key=@file` → 键值对。
fn parse_form_field(raw: &str) -> Option<Pair> {
    let (key, value) = raw.trim().split_once('=')?;
    let key = key.trim();
    if key.is_empty() {
        return None;
    }
    Some(Pair {
        key: key.to_string(),
        value: value.trim().trim_matches('"').trim_matches('\'').to_string(),
    })
}

/// `session=a; token=b` → 多条 Cookie。
fn parse_cookies(raw: &str) -> Vec<Pair> {
    raw.split(';')
        .filter_map(|part| {
            let (key, value) = part.trim().split_once('=')?;
            let key = key.trim();
            if key.is_empty() { None } else { Some(Pair { key: key.to_string(), value: value.trim().to_string() }) }
        })
        .collect()
}

/// 从命令里收集 `{{变量}}`，按出现顺序去重。
fn collect_variables(raw: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut rest = raw;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        let name = after[..end].trim().to_string();
        if !name.is_empty() && !found.contains(&name) {
            found.push(name);
        }
        rest = &after[end + 2..];
    }
    found
}

/// 取 URL 的路径部分（含查询串），解析失败时退回原串。
fn path_of(url: &str) -> String {
    let without_scheme = url.split_once("://").map(|(_, rest)| rest).unwrap_or(url);
    match without_scheme.find('/') {
        Some(index) => without_scheme[index..].to_string(),
        None => "/".to_string(),
    }
}

/// 解析一段 cURL 命令。
///
/// 支持的参数：`-X/--request`、`-H/--header`、`-d/--data/--data-raw`、`--data-binary`、
/// `-F/--form`、`-u/--user`、`-b/--cookie`；其余开关（`--compressed`、`-s`、`-k` 等）忽略。
///
/// # Errors
/// 缺少 URL 时返回中文原因，界面直接展示。
pub fn parse(input: &str) -> Result<ParsedCurl, CurlError> {
    let tokens = tokenize(input);
    if tokens.is_empty() {
        return Err("命令为空".to_string());
    }

    let mut method = String::new();
    let mut url = String::new();
    let mut headers: Vec<Pair> = Vec::new();
    let mut body = String::new();
    let mut form: Vec<Pair> = Vec::new();
    let mut cookie_header: Option<String> = None;
    let mut auth_type = "none".to_string();
    let mut auth_value = String::new();
    let mut body_mode = "none".to_string();
    let mut is_binary = false;

    let mut i = 0;
    while i < tokens.len() {
        let token = tokens[i].as_str();
        let next = tokens.get(i + 1).cloned();
        match token {
            "curl" | "curl.exe" if i == 0 => i += 1,
            "-X" | "--request" => {
                if let Some(value) = next {
                    method = value.to_uppercase();
                }
                i += 2;
            }
            "-H" | "--header" => {
                if let Some(value) = next {
                    if let Some(pair) = parse_header(&value) {
                        headers.push(pair);
                    }
                }
                i += 2;
            }
            "-d" | "--data" | "--data-raw" | "--data-ascii" => {
                if let Some(value) = next {
                    // 多条 `-d` 按 curl 语义用 `&` 拼接。
                    if body.is_empty() {
                        body = value;
                    } else {
                        body = format!("{body}&{value}");
                    }
                    body_mode = "text".to_string();
                }
                i += 2;
            }
            "--data-binary" => {
                if let Some(value) = next {
                    body = value.trim_start_matches('@').to_string();
                    is_binary = true;
                    body_mode = "binary".to_string();
                }
                i += 2;
            }
            "-F" | "--form" => {
                if let Some(value) = next {
                    if let Some(pair) = parse_form_field(&value) {
                        form.push(pair);
                    }
                }
                i += 2;
            }
            "-u" | "--user" => {
                if let Some(value) = next {
                    auth_type = "basic".to_string();
                    auth_value = value;
                }
                i += 2;
            }
            "-b" | "--cookie" => {
                if let Some(value) = next {
                    cookie_header = Some(value);
                }
                i += 2;
            }
            "-A" | "--user-agent" | "-e" | "--referer" | "-o" | "--output" | "-m" | "--max-time" => {
                // 有值但不需要落进请求结构的开关：跳过值，避免被当成 URL。
                i += 2;
            }
            _ => {
                // 位置参数：第一个像 URL 的 token 就是目标地址。
                if url.is_empty() && (token.contains("://") || token.starts_with("localhost")) {
                    url = token.to_string();
                }
                i += 1;
            }
        }
    }

    if url.is_empty() {
        return Err("没有找到请求地址（需要 http:// 或 https:// 开头的 URL）".to_string());
    }
    if method.is_empty() {
        method = if body.is_empty() && form.is_empty() { "GET".to_string() } else { "POST".to_string() };
    }

    if !form.is_empty() && body_mode == "none" {
        body_mode = "form".to_string();
        body = form
            .iter()
            .map(|pair| format!("{}={}", pair.key, pair.value))
            .collect::<Vec<_>>()
            .join("&");
    }
    if body_mode == "text" {
        let trimmed = body.trim();
        if (trimmed.starts_with('{') && trimmed.ends_with('}')) || (trimmed.starts_with('[') && trimmed.ends_with(']')) {
            body_mode = "json".to_string();
        }
    }
    if is_binary {
        body_mode = "binary".to_string();
    }

    // Authorization 头反推鉴权方式，导入后能填进鉴权面板而不是只留一条头。
    let mut cookies: Vec<Pair> = Vec::new();
    if let Some(raw) = cookie_header {
        cookies = parse_cookies(&raw);
    }
    for pair in &headers {
        if pair.key.eq_ignore_ascii_case("authorization") {
            let value = pair.value.trim();
            if let Some(token) = value.strip_prefix("Bearer ").or_else(|| value.strip_prefix("bearer ")) {
                auth_type = "bearer".to_string();
                auth_value = token.trim().to_string();
            } else if let Some(encoded) = value.strip_prefix("Basic ").or_else(|| value.strip_prefix("basic ")) {
                auth_type = "basic".to_string();
                auth_value = format!("Basic {encoded}");
            }
        }
        if pair.key.eq_ignore_ascii_case("cookie") && cookies.is_empty() {
            cookies = parse_cookies(&pair.value);
        }
    }

    Ok(ParsedCurl {
        method,
        path: path_of(&url),
        url,
        headers,
        body,
        body_mode,
        auth_type,
        auth_value,
        cookies,
        variables: collect_variables(input),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_simple_get() {
        let parsed = parse("curl https://api.example.com/users").expect("应当解析成功");
        assert_eq!(parsed.method, "GET");
        assert_eq!(parsed.url, "https://api.example.com/users");
        assert_eq!(parsed.path, "/users");
        assert_eq!(parsed.body_mode, "none");
    }

    #[test]
    fn parses_post_json_with_headers_and_variable() {
        let raw = r#"curl -X POST 'https://api.staging.shop.com/v1/orders' \
  -H 'Authorization: Bearer {{token}}' -H 'Content-Type: application/json' \
  -d '{"sku":"SKU-77","qty":2}'"#;
        let parsed = parse(raw).expect("应当解析成功");
        assert_eq!(parsed.method, "POST");
        assert_eq!(parsed.path, "/v1/orders");
        assert_eq!(parsed.headers.len(), 2);
        assert_eq!(parsed.body_mode, "json");
        assert_eq!(parsed.auth_type, "bearer");
        assert_eq!(parsed.auth_value, "{{token}}");
        assert_eq!(parsed.variables, vec!["token".to_string()]);
    }

    #[test]
    fn infers_post_from_data() {
        let parsed = parse(r#"curl https://api.example.com/users -d '{"name":"t"}'"#).expect("应当解析成功");
        assert_eq!(parsed.method, "POST");
    }

    #[test]
    fn parses_form_and_cookies() {
        let parsed = parse(r#"curl -F "name=test" -F "file=@/tmp/a.csv" -b "sid=1; lang=zh-CN" https://up.example.com/post"#)
            .expect("应当解析成功");
        assert_eq!(parsed.method, "POST");
        assert_eq!(parsed.body_mode, "form");
        assert_eq!(parsed.cookies.len(), 2);
        assert_eq!(parsed.cookies[0].key, "sid");
        assert_eq!(parsed.cookies[1].value, "zh-CN");
    }

    #[test]
    fn rejects_command_without_url() {
        let error = parse("curl -X POST -H 'A: b'").expect_err("缺 URL 应当失败");
        assert!(error.contains("请求地址"), "{error}");
    }

    #[test]
    fn skips_flags_with_values() {
        // `-o` / `-A` 的值不能被当成 URL。
        let parsed = parse("curl -sS -A 'qingqi/1.0' -o /tmp/out.json https://api.example.com/x").expect("应当解析成功");
        assert_eq!(parsed.url, "https://api.example.com/x");
    }
}
