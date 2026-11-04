//! URL 组装、查询参数合并、路径参数解析。


use anyhow::Result;
use url::Url;

use crate::model::{
    ApiEnvironment, ApiRequest,
    KeyValueRow,
};

use super::*;

/// Append query parameters to a base URL using `Url`'s structured query API.
/// Both regular params and query-located auth share this encoding path, so
/// keys/values with `&`, `=`, spaces, or non-ASCII bytes are percent-encoded
/// rather than being concatenated raw.

pub(crate) fn append_query_params(base_url: &str, params: &[(String, String)]) -> String {
    let mut url = match Url::parse(base_url) {
        Ok(url) => url,
        Err(_) => return base_url.to_string(),
    };
    {
        let mut query = url.query_pairs_mut();
        for (k, v) in params {
            query.append_pair(k, v);
        }
    }
    url.to_string()
}

pub fn split_request_url(raw: &str) -> (String, Vec<KeyValueRow>) {
    let (without_fragment, fragment) = raw
        .split_once('#')
        .map(|(url, fragment)| (url, Some(fragment)))
        .unwrap_or((raw, None));
    let (base, query) = without_fragment
        .split_once('?')
        .map(|(base, query)| (base, query))
        .unwrap_or((without_fragment, ""));
    let mut clean_base = base.to_string();
    if let Some(fragment) = fragment {
        clean_base.push('#');
        clean_base.push_str(fragment);
    }
    let params = url::form_urlencoded::parse(query.as_bytes())
        .map(|(key, value)| KeyValueRow::new(key.into_owned(), value.into_owned()))
        .collect();
    (clean_base, params)
}

pub fn compose_request_url(base: &str, rows: &[KeyValueRow]) -> String {
    let (without_fragment, fragment) = base
        .split_once('#')
        .map(|(url, fragment)| (url, Some(fragment)))
        .unwrap_or((base, None));
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    for row in rows
        .iter()
        .filter(|row| row.enabled && !row.key.trim().is_empty())
    {
        serializer.append_pair(row.key.trim(), &row.value);
    }
    let query = serializer.finish();
    let mut result = without_fragment.to_string();
    if !query.is_empty() {
        result.push('?');
        result.push_str(&query);
    }
    if let Some(fragment) = fragment {
        result.push('#');
        result.push_str(fragment);
    }
    result
}

pub fn merge_url_query_rows(
    existing: &[KeyValueRow],
    parsed: Vec<KeyValueRow>,
) -> Vec<KeyValueRow> {
    let mut used = vec![false; existing.len()];
    let mut merged = Vec::with_capacity(parsed.len() + existing.len());
    for parsed_row in parsed {
        let matching = existing
            .iter()
            .enumerate()
            .find(|(index, row)| !used[*index] && row.enabled && row.key == parsed_row.key);
        if let Some((index, row)) = matching {
            used[index] = true;
            let mut row = row.clone();
            row.value = parsed_row.value;
            merged.push(row);
        } else {
            merged.push(parsed_row);
        }
    }
    merged.extend(
        existing
            .iter()
            .enumerate()
            .filter(|(index, row)| !used[*index] && !row.enabled)
            .map(|(_, row)| row.clone()),
    );
    merged
}

pub fn extract_path_parameter_names(raw_url: &str) -> Vec<String> {
    let path = raw_url.split(['?', '#']).next().unwrap_or(raw_url);
    let mut names = Vec::new();
    let chars: Vec<char> = path.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        if chars[index] == '{' && (index == 0 || chars[index - 1] != '{') {
            if let Some(end_offset) = chars[index + 1..].iter().position(|ch| *ch == '}') {
                let end = index + 1 + end_offset;
                if end + 1 >= chars.len() || chars[end + 1] != '}' {
                    let name: String = chars[index + 1..end].iter().collect();
                    if valid_path_parameter_name(&name) && !names.contains(&name) {
                        names.push(name);
                    }
                }
                index = end;
            }
        }
        index += 1;
    }
    for segment in path.split('/') {
        if let Some(name) = segment.strip_prefix(':') {
            if valid_path_parameter_name(name) && !names.iter().any(|item| item == name) {
                names.push(name.to_string());
            }
        }
    }
    names
}

pub(crate) fn valid_path_parameter_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
}

pub fn merge_path_parameter_rows(existing: &[KeyValueRow], names: &[String]) -> Vec<KeyValueRow> {
    if names.is_empty() {
        return existing.to_vec();
    }
    names
        .iter()
        .map(|name| {
            existing
                .iter()
                .find(|row| row.key == *name)
                .cloned()
                .unwrap_or_else(|| KeyValueRow::new(name, ""))
        })
        .collect()
}

pub(crate) fn build_final_url(environment: &ApiEnvironment, request: &ApiRequest) -> String {
    let base_url = substitute_vars(environment.base_url.trim(), environment);
    let request_path =
        request_path_with_segments(request, |value| substitute_vars(value, environment))
            .unwrap_or_else(|_| request.path.clone());
    let path = substitute_vars(request_path.trim(), environment);
    let path = if path.starts_with("http://") || path.starts_with("https://") {
        path
    } else {
        let base = base_url.trim_end_matches('/');
        let route = if path.starts_with('/') {
            path
        } else {
            format!("/{path}")
        };
        format!("{base}{route}")
    };

    let query: Vec<(String, String)> = request
        .params
        .iter()
        .filter(|row| row.enabled && !row.key.trim().is_empty())
        .map(|row| {
            (
                row.key.trim().to_string(),
                substitute_vars(row.value.trim(), environment),
            )
        })
        .collect();
    if query.is_empty() {
        path
    } else {
        append_query_params(&path, &query)
    }
}

pub(crate) fn request_path_with_segments<F>(request: &ApiRequest, resolve: F) -> Result<String>
where
    F: Fn(&str) -> String,
{
    let base_path = resolve(request.path.trim());
    let names = extract_path_parameter_names(&base_path);
    if !names.is_empty() {
        let mut path = base_path;
        for name in names {
            let row = request
                .path_rows
                .iter()
                .find(|row| row.key == name)
                .ok_or_else(|| anyhow!("Path 参数 {name} 未配置"))?;
            if !row.enabled || row.value.trim().is_empty() {
                bail!("Path 参数 {name} 未启用或未填写");
            }
            let value = resolve(row.value.trim());
            let encoded = url::form_urlencoded::byte_serialize(value.as_bytes())
                .collect::<String>()
                .replace('+', "%20");
            path = path.replace(&format!("{{{name}}}"), &encoded);
            path = path
                .split('/')
                .map(|segment| {
                    if segment == format!(":{name}") {
                        encoded.as_str()
                    } else {
                        segment
                    }
                })
                .collect::<Vec<_>>()
                .join("/");
        }
        return Ok(path);
    }
    let extra_path = request
        .path_rows
        .iter()
        .filter(|row| row.enabled && !row.value.trim().is_empty())
        .map(|row| resolve(row.value.trim()).trim_matches('/').to_string())
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>();
    if extra_path.is_empty() {
        Ok(base_path)
    } else {
        Ok(format!(
            "{}/{}",
            base_path.trim_end_matches('/'),
            extra_path.join("/")
        ))
    }
}
