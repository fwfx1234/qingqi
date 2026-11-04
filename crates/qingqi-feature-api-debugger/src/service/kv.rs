//! KeyValue 文本解析格式化、认证字段解析、Base64。



use crate::model::KeyValueRow;


pub(crate) fn parse_kv_text(text: &str) -> Vec<KeyValueRow> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| {
            // A leading `#` marks a disabled row (round-trips with `format_kv_rows`).
            let (enabled, content) = match line.strip_prefix('#') {
                Some(rest) => (false, rest.trim()),
                None => (true, line),
            };
            let mut parts = content.splitn(3, '\t');
            let pair = parts.next().unwrap_or_default().trim();
            let value_type = parts.next().unwrap_or_default().trim();
            let description = parts.next().unwrap_or_default().trim();
            let (key, value) = pair
                .split_once('=')
                .or_else(|| pair.split_once(':'))
                .map(|(k, v)| (k.trim(), v.trim()))
                .unwrap_or((pair, ""));
            KeyValueRow {
                enabled,
                key: key.to_string(),
                value: value.to_string(),
                value_type: value_type.to_string(),
                description: description.to_string(),
            }
        })
        .collect()
}

pub(crate) fn parse_kv_lines(text: &str) -> Vec<(bool, String, String)> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| {
            let (enabled, content) = match line.strip_prefix('#') {
                Some(rest) => (false, rest.trim()),
                None => (true, line),
            };
            let pair = content.split('\t').next().unwrap_or_default().trim();
            let (key, value) = pair
                .split_once('=')
                .map(|(k, v)| (k.trim(), v.trim()))
                .unwrap_or((pair, ""));
            (enabled, key.to_string(), value.to_string())
        })
        .collect()
}

pub(crate) fn format_kv_rows(rows: &[KeyValueRow]) -> String {
    rows.iter()
        .filter(|r| !r.key.is_empty())
        .map(|r| {
            let mut body = format!("{}={}", r.key, r.value);
            let value_type = sanitize_kv_metadata(&r.value_type);
            let description = sanitize_kv_metadata(&r.description);
            if !value_type.is_empty() || !description.is_empty() {
                body.push('\t');
                body.push_str(&value_type);
                body.push('\t');
                body.push_str(&description);
            }
            if r.enabled { body } else { format!("# {body}") }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub(crate) fn sanitize_kv_metadata(value: &str) -> String {
    value.replace(['\t', '\n', '\r'], " ").trim().to_string()
}

pub(crate) fn format_auth(auth_type: &str, auth_value: &str) -> String {
    let t = auth_type.trim();
    let v = auth_value.trim();
    if t.is_empty() || t.eq_ignore_ascii_case("none") {
        return String::new();
    }
    match t.to_lowercase().as_str() {
        "bearer" => format!("Authorization=Bearer {v}"),
        "basic" => format!("Authorization=Basic {v}"),
        "apikey" => format!("X-API-Key={v}"),
        _ => format!("{t}={v}"),
    }
}

pub(crate) fn extract_auth_type(auth_rows: &[KeyValueRow]) -> String {
    for row in auth_rows {
        let key = row.key.trim().to_lowercase();
        if key == "authorization" {
            let val = row.value.trim();
            if val.starts_with("Bearer ") {
                return "bearer".into();
            } else if val.starts_with("Basic ") {
                return "basic".into();
            }
        } else if key == "x-api-key" {
            return "apikey".into();
        }
    }
    String::new()
}

pub(crate) fn extract_auth_value(auth_rows: &[KeyValueRow]) -> String {
    for row in auth_rows {
        let key = row.key.trim().to_lowercase();
        if key == "authorization" {
            let val = row.value.trim();
            if let Some(rest) = val.strip_prefix("Bearer ") {
                return rest.to_string();
            } else if let Some(rest) = val.strip_prefix("Basic ") {
                return rest.to_string();
            }
        } else if key == "x-api-key" {
            return row.value.trim().to_string();
        }
    }
    String::new()
}

pub(crate) const BASE64_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard base64 encode (with `=` padding). Implemented inline because the
/// workspace does not depend on a base64 crate and `reqwest` only pulls
/// `blocking`/`stream` features.
pub(crate) fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(BASE64_ALPHABET[((triple >> 18) & 0x3f) as usize] as char);
        out.push(BASE64_ALPHABET[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            BASE64_ALPHABET[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            BASE64_ALPHABET[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Standard base64 decode. Returns `None` on invalid input. Lossy bytes are
/// converted to a UTF-8 string by the caller when needed.
pub(crate) fn base64_decode(input: &str) -> Option<Vec<u8>> {
    let val = |c: u8| -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace() && *b != b'=')
        .collect();
    let mut out = Vec::with_capacity(cleaned.len() / 4 * 3);
    for chunk in cleaned.chunks(4) {
        let mut acc = 0u32;
        let mut bits = 0;
        for &c in chunk {
            acc = (acc << 6) | val(c)?;
            bits += 6;
        }
        // Left-align the accumulated bits and emit whole bytes.
        acc <<= 24 - bits;
        let n_bytes = bits / 8;
        for i in 0..n_bytes {
            out.push(((acc >> (16 - i * 8)) & 0xff) as u8);
        }
    }
    Some(out)
}
