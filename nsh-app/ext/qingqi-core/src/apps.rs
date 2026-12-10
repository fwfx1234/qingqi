//! 已安装应用索引：从 GPUI 版 `qingqi-platform::apps` + `app::app_index` 平移。
//!
//! 与 GPUI 一致的策略：
//! 1. 启动只做**探查**：仅列目录比对路径，未变化直接复用缓存，不做 plist/图标重活；
//! 2. 全量扫描分两阶段发布：先元数据（立即可搜），再补图标；
//! 3. 图标写入 `<cache>/app_icons`，加载时校验破损并清理；
//! 4. 别名 = 目录名 / 显示名 / 可执行名 / bundle id 及其归一化、驼峰拆分变体（不含显示名本身）。
//!
//! 全部重活在后台线程，UI 通过 `poll_scan` 轮询，绝不阻塞启动器首帧。

mod icons;
mod localized;

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{LazyLock, Mutex},
    thread,
};

use pinyin::ToPinyin;
use plist::Value as PlistValue;
use serde_json::{Value, json};

const SCAN_DIRS: &[&str] = &["/Applications", "/System/Applications", "/System/Library/CoreServices/Applications"];
/// 与 GPUI 相同的递归深度（/Applications 下一层套娃目录仍能扫到）。
const APP_SCAN_MAX_DEPTH: usize = 4;
/// 缓存版本：2 起带 `pinyin` 字段、图标 64px 裁边。旧缓存文件不再读取。
const CACHE_VERSION: u8 = 2;

/// 一条已安装应用记录（JSON 字段为 camelCase，直接交给 TSX）。
#[derive(Clone, Debug)]
pub struct InstalledApp {
    /// 显示名（优先中文本地化名）。
    pub name: String,
    /// `.app` 绝对路径。
    pub path: String,
    /// CFBundleIdentifier，部分应用没有。
    pub bundle_id: Option<String>,
    /// 已导出的 PNG 图标缓存路径。
    pub icon_path: Option<String>,
    /// 搜索别名（已展开归一化与驼峰拆分变体，不含显示名）。
    pub aliases: Vec<String>,
    /// 无图标时的首字占位。
    pub icon_letter: String,
    /// 显示名的拼音首字母（如「微信」→ `wx`）。
    pub pinyin: String,
    /// 预计算的小写检索文本：名称 / 路径 / bundle id / 别名 / 拼音，`\n` 分隔。
    pub search: String,
}

impl InstalledApp {
    /// 转换为 TSX 侧的 camelCase JSON 对象。
    pub fn to_json(&self) -> Value {
        json!({
            "name": self.name,
            "path": self.path,
            "bundleId": self.bundle_id,
            "iconPath": self.icon_path,
            "aliases": self.aliases,
            "iconLetter": self.icon_letter,
            "pinyin": self.pinyin,
            "search": self.search,
        })
    }

    fn from_json(value: &Value) -> Option<Self> {
        let name = value.get("name")?.as_str()?.to_string();
        let path = value.get("path")?.as_str()?.to_string();
        let aliases = string_array(value.get("aliases"));
        let mut app = Self {
            pinyin: value.get("pinyin").and_then(Value::as_str).unwrap_or("").to_string(),
            name,
            path,
            bundle_id: value.get("bundleId").and_then(Value::as_str).map(ToOwned::to_owned),
            icon_path: value
                .get("iconPath")
                .and_then(Value::as_str)
                .filter(|path| !path.is_empty())
                .map(ToOwned::to_owned),
            aliases,
            icon_letter: value.get("iconLetter").and_then(Value::as_str).unwrap_or("A").to_string(),
            search: value.get("search").and_then(Value::as_str).unwrap_or("").to_string(),
        };
        if app.pinyin.is_empty() {
            app.pinyin = pinyin_initials(&app.name);
        }
        if app.search.is_empty() {
            app.search = search_text(&app);
        }
        Some(app)
    }
}

fn string_array(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).map(ToOwned::to_owned).collect())
        .unwrap_or_default()
}

/// 后台扫描状态：扫描线程写，UI 线程通过 poll 读取。
#[derive(Default)]
struct ScanState {
    running: bool,
    done: bool,
    revision: u32,
    apps: Vec<InstalledApp>,
    error: Option<String>,
}

static SCAN_STATE: LazyLock<Mutex<ScanState>> = LazyLock::new(|| Mutex::new(ScanState::default()));

/// 启动后台索引刷新，立即返回；扫描中重复调用会被忽略。
///
/// `force` 为真时跳过探查直接重扫（用户按 ⌘R），否则先比对应用路径，
/// 没有增删就只把缓存交回去——与 GPUI `request_probe_scan` / `force_rescan` 等价。
pub fn start_scan(cache_dir: String, force: bool) -> Result<(), String> {
    {
        let mut state = SCAN_STATE.lock().map_err(|error| error.to_string())?;
        if state.running {
            return Ok(());
        }
        state.running = true;
        state.done = false;
        state.error = None;
    }
    thread::spawn(move || match refresh_index(&cache_dir, force) {
        Ok(apps) => publish_scan(Some(apps), None, true),
        Err(error) => publish_scan(None, Some(error), true),
    });
    Ok(())
}

/// 探查 →（必要时）元数据 → 图标 → 落盘，返回最终列表。
fn refresh_index(cache_dir: &str, force: bool) -> Result<Vec<InstalledApp>, String> {
    let cached = read_cache(cache_dir);
    if !force && !index_changed(&cached) {
        return Ok(cached);
    }

    let mut apps = scan_application_metadata();
    preserve_icon_paths(&mut apps, &cached);
    icons::clear_broken(&mut apps);
    // 先发布元数据，搜索页不必等 iconutil / 图片解码。
    publish_scan(Some(apps.clone()), None, false);

    icons::populate(&mut apps, &icons_dir(cache_dir));
    icons::clear_broken(&mut apps);
    write_cache(cache_dir, &apps)?;
    Ok(apps)
}

/// 只列目录拿路径，不读 plist：用于判断是否需要全量重扫（GPUI `probe_and_maybe_scan`）。
fn index_changed(cached: &[InstalledApp]) -> bool {
    let mut current = scan_application_paths();
    current.sort();
    current.dedup();
    let mut cached_paths = cached.iter().map(|app| app.path.clone()).collect::<Vec<_>>();
    cached_paths.sort();
    cached_paths.dedup();
    current != cached_paths
}

fn publish_scan(apps: Option<Vec<InstalledApp>>, error: Option<String>, done: bool) {
    if let Ok(mut state) = SCAN_STATE.lock() {
        if let Some(apps) = apps {
            state.apps = apps;
            state.revision = state.revision.wrapping_add(1);
        }
        state.error = error;
        state.done = done;
        state.running = !done;
    }
}

/// 一次轮询结果：`done` 为 true 表示本轮元数据与图标都已处理完。
pub struct ScanSnapshot {
    /// 本轮是否结束。
    pub done: bool,
    /// 结果版本号，变化即表示列表已更新。
    pub revision: u32,
    /// 当前应用列表。
    pub apps: Vec<InstalledApp>,
    /// 失败原因。
    pub error: Option<String>,
}

pub fn poll_scan() -> Result<ScanSnapshot, String> {
    let state = SCAN_STATE.lock().map_err(|error| error.to_string())?;
    Ok(ScanSnapshot {
        done: state.done,
        revision: state.revision,
        apps: state.apps.clone(),
        error: state.error.clone(),
    })
}

fn icons_dir(cache_dir: &str) -> PathBuf {
    Path::new(cache_dir).join("app_icons")
}

fn cache_file(cache_dir: &str) -> PathBuf {
    Path::new(cache_dir).join(format!("app-index-v{CACHE_VERSION}.json"))
}

fn read_cache(cache_dir: &str) -> Vec<InstalledApp> {
    let Ok(bytes) = fs::read(cache_file(cache_dir)) else {
        return Vec::new();
    };
    let Ok(Value::Array(rows)) = serde_json::from_slice::<Value>(&bytes) else {
        return Vec::new();
    };
    rows.iter().filter_map(InstalledApp::from_json).collect()
}

fn write_cache(cache_dir: &str, apps: &[InstalledApp]) -> Result<(), String> {
    fs::create_dir_all(cache_dir).map_err(|error| format!("创建索引缓存失败: {error}"))?;
    let rows: Vec<Value> = apps.iter().map(InstalledApp::to_json).collect();
    let bytes = serde_json::to_vec(&rows).map_err(|error| error.to_string())?;
    fs::write(cache_file(cache_dir), bytes).map_err(|error| format!("保存索引缓存失败: {error}"))
}

/// 读取本地缓存（不触发扫描），供启动器冷启动秒开。
pub fn cached(cache_dir: &str) -> Vec<InstalledApp> {
    let mut apps = read_cache(cache_dir);
    icons::clear_broken(&mut apps);
    apps
}

pub fn open(path: &str) -> Result<(), String> {
    Command::new("open").arg(path).spawn().map(|_| ()).map_err(|error| format!("启动失败: {error}"))
}

fn preserve_icon_paths(apps: &mut [InstalledApp], cached: &[InstalledApp]) {
    let icons: std::collections::HashMap<&str, &str> =
        cached.iter().filter_map(|app| app.icon_path.as_deref().map(|icon| (app.path.as_str(), icon))).collect();
    for app in apps.iter_mut() {
        if app.icon_path.is_none()
            && let Some(icon) = icons.get(app.path.as_str())
        {
            app.icon_path = Some((*icon).to_string());
        }
    }
}

fn scan_application_metadata() -> Vec<InstalledApp> {
    let mut apps = Vec::new();
    let mut seen = HashSet::new();
    for dir in SCAN_DIRS {
        collect_apps(Path::new(dir), 0, &mut seen, &mut apps);
    }
    if let Ok(home) = std::env::var("HOME") {
        collect_apps(&Path::new(&home).join("Applications"), 0, &mut seen, &mut apps);
    }
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps
}

/// 只扫路径（探查用）：不读 plist、不解析图标。
fn scan_application_paths() -> Vec<String> {
    let mut paths = HashSet::new();
    for dir in SCAN_DIRS {
        collect_app_paths(Path::new(dir), 0, &mut paths);
    }
    if let Ok(home) = std::env::var("HOME") {
        collect_app_paths(&Path::new(&home).join("Applications"), 0, &mut paths);
    }
    paths.into_iter().collect()
}

fn collect_apps(dir: &Path, depth: usize, seen: &mut HashSet<String>, apps: &mut Vec<InstalledApp>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("app") {
            if is_nested_helper_app(&path) {
                continue;
            }
            collect_apps(&path.join("Contents").join("Applications"), depth + 1, seen, apps);
            push_app(path, seen, apps);
            continue;
        }
        if depth < APP_SCAN_MAX_DEPTH && path.is_dir() && should_descend(&path) {
            collect_apps(&path, depth + 1, seen, apps);
        }
    }
}

fn collect_app_paths(dir: &Path, depth: usize, paths: &mut HashSet<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("app") {
            if !is_nested_helper_app(&path) {
                collect_app_paths(&path.join("Contents").join("Applications"), depth + 1, paths);
                paths.insert(path.to_string_lossy().to_string());
            }
            continue;
        }
        if depth < APP_SCAN_MAX_DEPTH && path.is_dir() && should_descend(&path) {
            collect_app_paths(&path, depth + 1, paths);
        }
    }
}

fn should_descend(path: &Path) -> bool {
    !path_is_inside_contents(path)
}

fn path_is_inside_contents(path: &Path) -> bool {
    path.components().any(|part| part.as_os_str().to_string_lossy().eq_ignore_ascii_case("Contents"))
}

fn is_nested_helper_app(path: &Path) -> bool {
    path_is_inside_contents(path) && !has_component_pair(path, "Contents", "Applications")
}

fn has_component_pair(path: &Path, left: &str, right: &str) -> bool {
    let mut saw_left = false;
    for component in path.components() {
        let value = component.as_os_str().to_string_lossy();
        if saw_left && value.eq_ignore_ascii_case(right) {
            return true;
        }
        saw_left = value.eq_ignore_ascii_case(left);
    }
    false
}

fn push_app(path: PathBuf, seen: &mut HashSet<String>, apps: &mut Vec<InstalledApp>) {
    let Some(stem) = path.file_stem().and_then(|value| value.to_str()).map(ToOwned::to_owned) else {
        return;
    };
    let info = read_info_plist(&path);
    let bundle_id = plist_string(&info, "CFBundleIdentifier");
    let name = localized::display_name(&path, &info, &stem);
    let dedupe = bundle_id.clone().unwrap_or_else(|| name.clone()).to_lowercase();
    if stem.is_empty() || dedupe.is_empty() || !seen.insert(dedupe) {
        return;
    }

    let aliases = app_aliases(
        [
            Some(stem.as_str()),
            plist_string(&info, "CFBundleDisplayName").as_deref(),
            plist_string(&info, "CFBundleName").as_deref(),
            plist_string(&info, "CFBundleExecutable").as_deref(),
            bundle_id.as_deref(),
            bundle_id.as_deref().and_then(bundle_id_suffix),
        ],
        &name,
    );
    let pinyin = pinyin_initials(&name);
    let mut app = InstalledApp {
        icon_letter: name.chars().next().unwrap_or('A').to_string(),
        name,
        path: path.to_string_lossy().to_string(),
        bundle_id,
        icon_path: None,
        aliases,
        pinyin,
        search: String::new(),
    };
    app.search = search_text(&app);
    apps.push(app);
}

/// 检索文本：名称 / 路径 / bundle id（原样 + 归一化）、别名（原样 + 归一化 + 拼音）。
/// 与 GPUI `app_index_store::search_text` 一致，TS 侧只做 `includes` 过滤。
fn search_text(app: &InstalledApp) -> String {
    let bundle_id = app.bundle_id.clone().unwrap_or_default();
    let mut values = vec![
        app.name.clone(),
        app.path.clone(),
        bundle_id.clone(),
        normalize(&app.name),
        normalize(&app.path),
        normalize(&bundle_id),
    ];
    for alias in &app.aliases {
        values.push(alias.clone());
        values.push(normalize(alias));
    }
    if !app.pinyin.is_empty() {
        values.push(app.pinyin.clone());
    }
    for alias in &app.aliases {
        let alias_pinyin = pinyin_initials(alias);
        if !alias_pinyin.is_empty() && alias_pinyin != app.pinyin {
            values.push(alias_pinyin);
        }
    }
    values.join("\n").to_lowercase()
}

fn normalize(value: &str) -> String {
    value.chars().filter(|ch| !matches!(ch, ' ' | '-' | '_' | '.' | '/' | '\\')).flat_map(char::to_lowercase).collect()
}

fn pinyin_initials(text: &str) -> String {
    let mut initials = String::new();
    let mut has_chinese = false;
    for item in text.to_pinyin().flatten() {
        has_chinese = true;
        if let Some(first) = item.plain().chars().next() {
            initials.push(first);
        }
    }
    if has_chinese { initials } else { String::new() }
}

/// 别名 = 原样 + 归一化 + 驼峰拆分，去重后剔除显示名本身（与 GPUI `app_aliases` 一致）。
fn app_aliases<'a>(values: impl IntoIterator<Item = Option<&'a str>>, display_name: &str) -> Vec<String> {
    let raw = unique_strings(values);

    let mut expanded: Vec<String> = Vec::new();
    for alias in &raw {
        expanded.push(alias.clone());
        let normalized = normalize(alias);
        if !normalized.is_empty() && normalized != alias.to_lowercase() {
            expanded.push(normalized);
        }
        let split = camel_case_split(alias);
        if !split.is_empty() && !raw.iter().any(|item| item.eq_ignore_ascii_case(&split)) {
            expanded.push(split);
        }
    }

    let mut aliases = unique_strings(expanded.iter().map(|value| Some(value.as_str())));
    aliases.retain(|alias| !alias.eq_ignore_ascii_case(display_name));
    aliases
}

fn unique_strings<'a>(values: impl IntoIterator<Item = Option<&'a str>>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for value in values.into_iter().flatten() {
        let value = value.trim();
        if !value.is_empty() && seen.insert(value.to_lowercase()) {
            result.push(value.to_string());
        }
    }
    result
}

/// 驼峰拆分成空格分隔的小写词：`VSCode` → `vs code`。
/// 已经带空格/连字符的、或拆不出变化的返回空串（GPUI 同款规则）。
fn camel_case_split(value: &str) -> String {
    if value.contains(' ') || value.contains('-') || value.contains('_') {
        return String::new();
    }
    if !value.chars().any(|ch| ch.is_uppercase()) {
        return String::new();
    }

    let chars: Vec<char> = value.chars().collect();
    let mut words: Vec<String> = Vec::new();
    let mut start = 0;
    while start < chars.len() {
        let mut end = start + 1;
        if chars[start].is_uppercase() {
            // 连续大写视为缩写，遇到小写时把最后一个大写留给下一个词。
            while end < chars.len() && chars[end].is_uppercase() {
                end += 1;
            }
            if end - start > 1 && end < chars.len() && chars[end].is_lowercase() {
                end -= 1;
            }
            if end - start == 1 && end < chars.len() && chars[end].is_lowercase() {
                while end < chars.len() && chars[end].is_lowercase() {
                    end += 1;
                }
            }
        } else {
            while end < chars.len() && !chars[end].is_uppercase() {
                end += 1;
            }
        }
        words.push(chars[start..end].iter().collect::<String>().to_lowercase());
        start = end;
    }

    let result = words.join(" ");
    if result == value.to_lowercase() { String::new() } else { result }
}

fn bundle_id_suffix(bundle_id: &str) -> Option<&str> {
    bundle_id.split('.').next_back().filter(|suffix| !suffix.is_empty())
}

fn read_info_plist(app: &Path) -> plist::Dictionary {
    let plist = app.join("Contents").join("Info.plist");
    let Ok(bytes) = fs::read(plist) else {
        return plist::Dictionary::new();
    };
    PlistValue::from_reader_xml(bytes.as_slice())
        .or_else(|_| PlistValue::from_reader(std::io::Cursor::new(bytes)))
        .ok()
        .and_then(|value| value.into_dictionary())
        .unwrap_or_default()
}

fn plist_string(info: &plist::Dictionary, key: &str) -> Option<String> {
    info.get(key).and_then(PlistValue::as_string).map(ToOwned::to_owned).filter(|value| !value.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_text_includes_alias_path_and_pinyin() {
        let app = InstalledApp {
            name: "微信".into(),
            path: "/Applications/WeChat.app".into(),
            bundle_id: Some("com.tencent.xin".into()),
            icon_path: None,
            aliases: vec!["WeChat".into(), "wechat".into()],
            icon_letter: "微".into(),
            pinyin: "wx".into(),
            search: String::new(),
        };
        let text = search_text(&app);
        assert!(text.contains("wechat"));
        assert!(text.contains("/applications/wechat.app"));
        assert!(text.contains("comtencentxin"));
        assert!(text.contains("wx"));
    }

    #[test]
    fn aliases_exclude_display_name_and_split_camel_case() {
        let aliases = app_aliases(
            [Some("Visual Studio Code"), Some("VSCode"), Some("com.microsoft.VSCode")],
            "Visual Studio Code",
        );
        assert!(!aliases.iter().any(|alias| alias == "Visual Studio Code"));
        assert!(aliases.iter().any(|alias| alias == "VSCode"));
        assert!(aliases.iter().any(|alias| alias == "vs code"));
        assert!(aliases.iter().any(|alias| alias == "com.microsoft.VSCode"));
        assert!(aliases.iter().any(|alias| alias == "commicrosoftvscode"));
    }

    #[test]
    fn camel_case_split_matches_gpui_rules() {
        assert_eq!(camel_case_split("VSCode"), "vs code");
        assert_eq!(camel_case_split("MicrosoftWord"), "microsoft word");
        assert_eq!(camel_case_split("VisualStudioCode"), "visual studio code");
        assert_eq!(camel_case_split("Visual Studio Code"), "");
        assert_eq!(camel_case_split("already-separated"), "");
        assert_eq!(camel_case_split("safari"), "");
    }

    #[test]
    fn normalize_strips_separators() {
        assert_eq!(normalize("com.apple.Safari"), "comapplesafari");
        assert_eq!(normalize("my-app_name.v2"), "myappnamev2");
    }

    #[test]
    fn nested_helper_apps_are_skipped() {
        assert!(is_nested_helper_app(Path::new("/Applications/Xcode.app/Contents/PlugIns/foo.app")));
        assert!(!is_nested_helper_app(Path::new("/Applications/Xcode.app/Contents/Applications/Devices.app")));
        assert!(!is_nested_helper_app(Path::new("/Applications/Safari.app")));
    }

    #[test]
    fn cache_roundtrip_keeps_pinyin_and_search() {
        let app = InstalledApp {
            name: "微信".into(),
            path: "/Applications/WeChat.app".into(),
            bundle_id: Some("com.tencent.xin".into()),
            icon_path: None,
            aliases: vec!["WeChat".into()],
            icon_letter: "微".into(),
            pinyin: "wx".into(),
            search: String::new(),
        };
        let mut app = app;
        app.search = search_text(&app);
        let restored = InstalledApp::from_json(&app.to_json()).expect("json roundtrip");
        assert_eq!(restored.pinyin, "wx");
        assert_eq!(restored.search, app.search);
    }
}
