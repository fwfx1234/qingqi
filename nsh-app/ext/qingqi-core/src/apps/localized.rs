//! 应用中文本地化显示名：与 GPUI `apps/macos.rs` 的 `display_name_from_info` 同一套规则。
//!
//! 优先级：`*.lproj/InfoPlist.strings`（逐语言）→ `InfoPlist.loctable`（系统应用）→ 英文名。
//! .strings 与 .loctable 都自己解析，不 fork `plutil`——每个应用少 5 次子进程，
//! 全量扫描从「十几秒」降到「几百毫秒」。

use std::{collections::HashMap, fs, io::Cursor, path::Path};

use plist::Value;

/// `.strings` / `.loctable` 里认可的中文语言目录，按优先级排列。
const CHINESE_LOCALES: &[&str] = &["zh-Hans", "zh-CN", "zh-Hant", "zh-TW", "zh-HK", "zh", "zh_CN", "cn"];

/// `.loctable` 顶层的中文语言键。
const CHINESE_LOCALE_KEYS: &[&str] = &["zh_CN", "zh_HK", "zh_TW", "zh-Hans", "zh-Hant", "zh_CN.lproj"];

/// 计算应用显示名：中文本地化名优先，否则用 plist 里的英文名，最后退回目录名。
pub fn display_name(app: &Path, info: &plist::Dictionary, stem: &str) -> String {
    let english = super::unique_strings([
        super::plist_string(info, "CFBundleDisplayName").as_deref(),
        super::plist_string(info, "CFBundleName").as_deref(),
        Some(stem),
    ])
    .into_iter()
    .next()
    .unwrap_or_else(|| stem.to_string());

    if let Some(chinese) = chinese_name_from_strings(app) {
        return chinese;
    }
    if let Some(chinese) = chinese_name_from_loctable(app) {
        return chinese;
    }
    english
}

fn chinese_name_from_strings(app: &Path) -> Option<String> {
    let resources = app.join("Contents").join("Resources");
    for locale in CHINESE_LOCALES {
        let file = resources.join(format!("{locale}.lproj")).join("InfoPlist.strings");
        if let Some(name) = read_chinese_name(&file) {
            return Some(name);
        }
    }

    // 语言目录名不标准时（如 `zh_CN.lproj` 之外的写法）逐个兜一遍。
    for entry in fs::read_dir(&resources).ok()?.flatten() {
        let dir = entry.path();
        if dir.extension().and_then(|ext| ext.to_str()) != Some("lproj") {
            continue;
        }
        let file = dir.join("InfoPlist.strings");
        if file.exists()
            && let Some(name) = read_chinese_name(&file)
        {
            return Some(name);
        }
    }
    None
}

fn chinese_name_from_loctable(app: &Path) -> Option<String> {
    let path = app.join("Contents").join("Resources").join("InfoPlist.loctable");
    let bytes = fs::read(path).ok()?;
    let plist = Value::from_reader(Cursor::new(&bytes)).ok()?;
    let dict = plist.as_dictionary()?;

    for key in CHINESE_LOCALE_KEYS {
        if let Some(Value::Dictionary(locale)) = dict.get(*key) {
            for name_key in ["CFBundleDisplayName", "CFBundleName"] {
                if let Some(name) = locale.get(name_key).and_then(Value::as_string) {
                    let name = name.trim();
                    if is_chinese(name) {
                        return Some(name.to_string());
                    }
                }
            }
        }
    }
    None
}

fn read_chinese_name(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let text = decode_strings(&bytes)?;
    let dict = parse_nextstep_strings(&text)?;
    for key in ["CFBundleDisplayName", "CFBundleName"] {
        if let Some(name) = dict.get(key) {
            let name = name.trim();
            if is_chinese(name) {
                return Some(name.to_string());
            }
        }
    }
    None
}

/// `.strings` 可能是 UTF-8（带或不带 BOM）或 UTF-16 BE/LE。
fn decode_strings(bytes: &[u8]) -> Option<String> {
    if bytes.len() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF {
        return String::from_utf8(bytes[3..].to_vec()).ok();
    }
    if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
        return decode_utf16(&bytes[2..], true);
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        return decode_utf16(&bytes[2..], false);
    }
    // 没有 BOM 时按 UTF-8 处理：macOS 自带 .strings 基本都是 UTF-16 + BOM 或 UTF-8。
    String::from_utf8(bytes.to_vec()).ok()
}

fn decode_utf16(bytes: &[u8], big_endian: bool) -> Option<String> {
    let units = bytes.chunks_exact(2).map(|chunk| {
        if big_endian { u16::from_be_bytes([chunk[0], chunk[1]]) } else { u16::from_le_bytes([chunk[0], chunk[1]]) }
    });
    char::decode_utf16(units).collect::<Result<String, _>>().ok()
}

/// 解析 OpenStep 风格的 `.strings`：`"key" = "value";`，允许 `//`/`/* */` 注释。
fn parse_nextstep_strings(text: &str) -> Option<HashMap<String, String>> {
    let chars: Vec<char> = text.chars().collect();
    let mut dict = HashMap::new();
    let mut index = 0;

    while index < chars.len() {
        while index < chars.len() && chars[index].is_whitespace() {
            index += 1;
        }
        if index >= chars.len() || chars[index] != '"' {
            index += 1;
            continue;
        }
        index += 1;

        let key_start = index;
        while index < chars.len() && chars[index] != '"' {
            if chars[index] == '\\' {
                index += 1;
            }
            if index < chars.len() {
                index += 1;
            }
        }
        let key = unescape(&chars[key_start..index]);
        if index < chars.len() {
            index += 1;
        }

        while index < chars.len() && chars[index].is_whitespace() {
            index += 1;
        }
        if index >= chars.len() || chars[index] != '=' {
            continue;
        }
        index += 1;
        while index < chars.len() && chars[index].is_whitespace() {
            index += 1;
        }
        if index >= chars.len() || chars[index] != '"' {
            continue;
        }
        index += 1;

        let value_start = index;
        while index < chars.len() && chars[index] != '"' {
            if chars[index] == '\\' {
                index += 1;
            }
            if index < chars.len() {
                index += 1;
            }
        }
        let value = unescape(&chars[value_start..index]);
        if index < chars.len() {
            index += 1;
        }

        dict.entry(key).or_insert(value);
        while index < chars.len() && chars[index] != ';' && chars[index] != '\n' {
            index += 1;
        }
        if index < chars.len() {
            index += 1;
        }
    }

    if dict.is_empty() { None } else { Some(dict) }
}

fn unescape(chars: &[char]) -> String {
    let mut result = String::with_capacity(chars.len());
    let mut index = 0;
    while index < chars.len() {
        if chars[index] == '\\' && index + 1 < chars.len() {
            match chars[index + 1] {
                'n' => result.push('\n'),
                't' => result.push('\t'),
                'r' => result.push('\r'),
                other => result.push(other),
            }
            index += 2;
        } else {
            result.push(chars[index]);
            index += 1;
        }
    }
    result
}

fn is_chinese(value: &str) -> bool {
    value.chars().any(|ch| {
        matches!(ch,
            '\u{4E00}'..='\u{9FFF}' |  // 基本汉字
            '\u{3400}'..='\u{4DBF}' |  // 扩展 A
            '\u{20000}'..='\u{2A6DF}'  // 扩展 B
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_nextstep_strings() {
        let text = r#"
        /* comment */
        "CFBundleDisplayName" = "邮件";
        "CFBundleName" = "Mail";
        "#;
        let parsed = parse_nextstep_strings(text).expect("should parse");
        assert_eq!(parsed.get("CFBundleDisplayName").map(String::as_str), Some("邮件"));
        assert_eq!(parsed.get("CFBundleName").map(String::as_str), Some("Mail"));
    }

    #[test]
    fn decodes_utf16_be_with_bom() {
        let source = "\"CFBundleName\" = \"邮件\";";
        let mut bytes = vec![0xFE, 0xFF];
        for unit in source.encode_utf16() {
            bytes.extend_from_slice(&unit.to_be_bytes());
        }
        let decoded = decode_strings(&bytes).expect("utf16");
        assert_eq!(decoded, source);
    }

    #[test]
    fn detects_chinese_names() {
        assert!(is_chinese("邮件"));
        assert!(!is_chinese("Mail"));
    }
}
