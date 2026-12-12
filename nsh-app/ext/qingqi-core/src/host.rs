//! 宿主侧通用能力：系统信息、文件树、进程、纯数据处理。
//!
//! 这些能力过去散落在 TSX 里用 `fs/promises`、`process` 拼装，既受 nsh 能力白名单
//! 限制，又无法复用旧版本的成熟实现。现在统一由 Rust 侧提供，TS SDK 只做
//! 「参数归一 + HostError 包装」，保证所有插件走同一条真实路径。
//!
//! 所有方法返回 `Outcome`：`ok` 为 false 时 `error` 是失败原因，
//! `data` 是 JSON 字符串。


use crate::Outcome;
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde_json::{Value, json};

/// store / secrets 的进程内读缓存：key 是文件绝对路径。
static BUCKET_CACHE: Mutex<BTreeMap<String, Value>> = Mutex::new(BTreeMap::new());
/// 串行化 store / secrets 的写，避免并发读改写相互覆盖。
static BUCKET_WRITER: Mutex<()> = Mutex::new(());

/// 插件 id 转安全文件名：保留字母数字与 `.` `_` `-`，其余替换为下划线。
fn safe_id(id: &str) -> String {
    id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' }).collect()
}

/// 某个插件的 bucket 文件（store / secrets 共用同一套命名规则）。
fn bucket_file(dir: &str, owner: &str) -> String {
    format!("{}/{}.json", dir.trim_end_matches('/'), safe_id(owner))
}

/// 确保文件的父目录存在。
fn ensure_parent(path: &str) -> std::io::Result<()> {
    if let Some(pos) = path.rfind('/') {
        if pos > 0 {
            fs::create_dir_all(&path[..pos])?;
        }
    }
    Ok(())
}

/// 读一个 bucket：先查进程内缓存，未命中再读文件；解析失败按空对象处理。
fn read_bucket(file: &str) -> Value {
    if let Ok(cache) = BUCKET_CACHE.lock() {
        if let Some(hit) = cache.get(file) {
            return hit.clone();
        }
    }
    let parsed = fs::read_to_string(file)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .filter(|value| value.is_object())
        .unwrap_or_else(|| json!({}));
    if let Ok(mut cache) = BUCKET_CACHE.lock() {
        cache.insert(file.to_string(), parsed.clone());
    }
    parsed
}

/// 校验并落盘一个 bucket，同时更新缓存。调用方必须已持有 `BUCKET_WRITER`。
/// 5 MB 配额沿用 nsh Storage 约定。
fn write_bucket_locked(file: &str, bucket: &Value) -> Result<(), String> {
    let serialized = serde_json::to_string(bucket).map_err(|e| format!("序列化失败：{e}"))?;
    if serialized.len() > 5 * 1024 * 1024 {
        return Err("存储超过 5 MB 配额，请改用 db".into());
    }
    ensure_parent(file).map_err(|e| format!("创建目录失败：{e}"))?;
    fs::write(file, serialized).map_err(|e| format!("写入失败：{e}"))?;
    if let Ok(mut cache) = BUCKET_CACHE.lock() {
        cache.insert(file.to_string(), bucket.clone());
    }
    Ok(())
}

/// 单独落盘（调用方没有可读改的现成 bucket，如 `store_clear`）。
fn write_bucket(file: &str, bucket: &Value) -> Result<(), String> {
    let _guard = BUCKET_WRITER.lock().map_err(|_| "写锁被占用".to_string())?;
    write_bucket_locked(file, bucket)
}

/// 在写锁内完成一次完整的读-改-写事务。
/// 只锁 `fs::write` 会让两个并发调用读到同一份旧 bucket 后互相覆盖，
/// 因此把读、改、落盘都放进同一把锁里；`write_bucket_locked` 不再二次加锁。
fn mutate_bucket<F>(file: &str, mutate: F) -> Result<(), String>
where
    F: FnOnce(&mut Value) -> Result<(), String>,
{
    let _guard = BUCKET_WRITER.lock().map_err(|_| "写锁被占用".to_string())?;
    let mut bucket = read_bucket(file);
    mutate(&mut bucket)?;
    write_bucket_locked(file, &bucket)
}

/// 一次宿主能力调用的结果。TS 侧据此抛 `HostError` 或解析 `data`。

fn ok(value: Value) -> Outcome {
    Outcome { ok: true, error: String::new(), data: value.to_string() }
}

fn fail(message: impl Into<String>) -> Outcome {
    Outcome { ok: false, error: message.into(), data: String::new() }
}

fn as_array(raw: &str) -> Vec<String> {
    serde_json::from_str(raw).unwrap_or_default()
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 宿主通用能力。插件通过 `qingqi.app` / `qingqi.fs` / `qingqi.proc` / `qingqi.data` 间接使用。
pub struct Host;

impl Host {
    /// 组装应用信息。`version` / `api_version` / `nsh_version` 由宿主常量传入。
    pub fn info(version: String, api_version: String, nsh_version: String) -> Outcome {
        let platform = match std::env::consts::OS {
            "macos" => "macos",
            "windows" => "windows",
            "linux" => "linux",
            other => other,
        };
        let arch = match std::env::consts::ARCH {
            "aarch64" => "arm64",
            other => other,
        };
        ok(json!({
            "name": "QingQi",
            "version": version,
            "platform": platform,
            "arch": arch,
            "apiVersion": api_version,
            "nshVersion": nsh_version,
        }))
    }

    /// 在文件管理器中定位并选中文件。
    pub fn reveal(path: String) -> Outcome {
        let status = if cfg!(target_os = "macos") {
            Command::new("open").arg("-R").arg(&path).status()
        } else if cfg!(target_os = "windows") {
            Command::new("explorer").arg(format!("/select,{}", path)).status()
        } else {
            Command::new("xdg-open").arg(&path).status()
        };
        match status {
            Ok(result) if result.success() => ok(json!({})),
            Ok(result) => fail(format!("定位失败：{result}")),
            Err(error) => fail(format!("定位失败：{error}")),
        }
    }

    /// 用系统默认应用打开 URL 或本地文件。
    pub fn open(target: String) -> Outcome {
        let status = if cfg!(target_os = "macos") {
            Command::new("open").arg(&target).status()
        } else if cfg!(target_os = "windows") {
            Command::new("cmd").args(["/C", "start", "", &target]).status()
        } else {
            Command::new("xdg-open").arg(&target).status()
        };
        match status {
            Ok(result) if result.success() => ok(json!({})),
            Ok(result) => fail(format!("打开失败：{result}")),
            Err(error) => fail(format!("打开失败：{error}")),
        }
    }

    /// 递归删除文件或目录，无法删除时返回真实原因（不静默忽略）。
    pub fn remove_tree(path: String) -> Outcome {
        let target = Path::new(&path);
        if !target.exists() {
            return fail(format!("路径不存在：{path}"));
        }
        let result = if target.is_dir() { fs::remove_dir_all(target) } else { fs::remove_file(target) };
        match result {
            Ok(()) => ok(json!({})),
            Err(error) => fail(format!("删除失败：{error}")),
        }
    }

    /// 读取文件/目录元信息。
    pub fn stat(path: String) -> Outcome {
        match fs::metadata(&path) {
            Ok(meta) => {
                let name = Path::new(&path)
                    .file_name()
                    .map(|value| value.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.clone());
                ok(json!({
                    "name": name,
                    "path": path,
                    "isDir": meta.is_dir(),
                    "size": meta.len(),
                    "modified": modified_ms(&meta),
                }))
            }
            Err(error) => fail(format!("读取元信息失败：{error}")),
        }
    }

    /// 列出目录内容，跳过隐藏文件（`.` 开头）。
    pub fn list(path: String) -> Outcome {
        let entries = match fs::read_dir(&path) {
            Ok(entries) => entries,
            Err(error) => return fail(format!("列出目录失败：{error}")),
        };
        let mut out = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let full = format!("{}/{}", path.trim_end_matches('/'), name);
            if let Ok(meta) = fs::metadata(&full) {
                out.push(json!({
                    "name": name,
                    "path": full,
                    "isDir": meta.is_dir(),
                    "size": meta.len(),
                    "modified": modified_ms(&meta),
                }));
            }
        }
        ok(Value::Array(out))
    }

    /// 运行一条命令并等待结束。`args` / `env` 都是 JSON（字符串数组 / 字符串对象）。
    /// 超时会终止子进程并返回失败。
    pub fn run(cmd: String, args: String, cwd: String, timeout_ms: u32, env: String) -> Outcome {
        let argv: Vec<String> = as_array(&args);
        let env_map: BTreeMap<String, String> = serde_json::from_str(&env).unwrap_or_default();
        let mut command = Command::new(&cmd);
        command.args(&argv);
        if !cwd.is_empty() {
            command.current_dir(&cwd);
        }
        for (key, value) in env_map {
            command.env(key, value);
        }
        let mut child = match command.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() {
            Ok(child) => child,
            Err(error) => return fail(format!("启动命令失败：{error}")),
        };

        // 输出必须在独立线程持续排空：等进程退出后再读会让超过管道缓冲（约 64 KB）
        // 的子进程卡在写管道上，永远等不到退出，最终被误判为超时。
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            let mut out = Vec::new();
            let mut err = Vec::new();
            if let Some(mut pipe) = stdout {
                let _ = pipe.read_to_end(&mut out);
            }
            if let Some(mut pipe) = stderr {
                let _ = pipe.read_to_end(&mut err);
            }
            let _ = tx.send((out, err));
        });

        let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(1) as u64);
        let mut collected: Option<(Vec<u8>, Vec<u8>)> = None;
        loop {
            if collected.is_none() {
                if let Ok(pair) = rx.try_recv() {
                    collected = Some(pair);
                }
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    // 进程已退出，但读取线程可能稍晚送达最后一批输出，短暂等待收齐。
                    if collected.is_none() {
                        if let Ok(pair) = rx.recv_timeout(Duration::from_millis(50)) {
                            collected = Some(pair);
                        }
                    }
                    let (out, err) = collected.unwrap_or_default();
                    return ok(json!({
                        "code": status.code(),
                        "stdout": String::from_utf8_lossy(&out).into_owned(),
                        "stderr": String::from_utf8_lossy(&err).into_owned(),
                    }));
                }
                Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(8)),
                Ok(None) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return fail(format!("命令超时：{cmd}"));
                }
                Err(error) => return fail(format!("等待命令失败：{error}")),
            }
        }
    }

    /// 在 `PATH` 中查找命令；找不到时返回空串。
    pub fn which(cmd: String) -> Outcome {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let found = std::env::split_paths(&path).find_map(|dir| {
            let candidate = dir.join(&cmd);
            if candidate.is_file() { Some(candidate.to_string_lossy().into_owned()) } else { None }
        });
        ok(json!({ "path": found.unwrap_or_default() }))
    }

    /// UTF-8 文本编码为 base64。
    pub fn base64_encode(text: String) -> Outcome {
        use base64::Engine;
        let encoded = base64::engine::general_purpose::STANDARD.encode(text.as_bytes());
        ok(json!({ "data": encoded }))
    }

    /// base64 解码为 UTF-8 文本；非法输入返回空串。
    pub fn base64_decode(text: String) -> Outcome {
        use base64::Engine;
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(text.as_bytes())
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .unwrap_or_default();
        ok(json!({ "data": decoded }))
    }

    /// 解析纯数字时间戳（秒或毫秒）。非数字返回 `null`，由 TS 侧用 `Date.parse` 兜底。
    pub fn timestamp_parse(value: String) -> Outcome {
        let trimmed = value.trim();
        if trimmed.is_empty() || !trimmed.chars().all(|char| char.is_ascii_digit()) {
            return ok(json!({ "ms": null }));
        }
        let number: i64 = trimmed.parse().unwrap_or(0);
        let ms = if trimmed.len() <= 10 { number.saturating_mul(1000) } else { number };
        ok(json!({ "ms": ms }))
    }

    // ── fs：文件读写全部在 Rust，TS 只做参数归一与错误包装 ──────────────

    /// 读取 UTF-8 文本。
    pub fn read_text(path: String) -> Outcome {
        match fs::read_to_string(&path) {
            Ok(text) => ok(json!({ "data": text })),
            Err(error) => fail(format!("读取失败：{path}：{error}")),
        }
    }

    /// 读取原始字节，以 base64 字符串返回（module 边界不支持裸字节）。
    pub fn read_bytes(path: String) -> Outcome {
        use base64::Engine;
        match fs::read(&path) {
            Ok(bytes) => ok(json!({
                "data": base64::engine::general_purpose::STANDARD.encode(bytes)
            })),
            Err(error) => fail(format!("读取失败：{path}：{error}")),
        }
    }

    /// 写入 UTF-8 文本，自动创建父目录。
    pub fn write_text(path: String, data: String) -> Outcome {
        if let Err(error) = ensure_parent(&path) {
            return fail(format!("创建目录失败：{error}"));
        }
        match fs::write(&path, data) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(format!("写入失败：{path}：{error}")),
        }
    }

    /// 写入字节（data 为 base64 字符串），自动创建父目录。
    pub fn write_bytes(path: String, data: String) -> Outcome {
        use base64::Engine;
        let bytes = match base64::engine::general_purpose::STANDARD.decode(data.as_bytes()) {
            Ok(bytes) => bytes,
            Err(error) => return fail(format!("base64 解码失败：{error}")),
        };
        if let Err(error) = ensure_parent(&path) {
            return fail(format!("创建目录失败：{error}"));
        }
        match fs::write(&path, bytes) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(format!("写入失败：{path}：{error}")),
        }
    }

    /// 追加文本；文件不存在则创建。
    pub fn append_text(path: String, data: String) -> Outcome {
        use std::io::Write;
        if let Err(error) = ensure_parent(&path) {
            return fail(format!("创建目录失败：{error}"));
        }
        match fs::OpenOptions::new().create(true).append(true).open(&path) {
            Ok(mut file) => match file.write_all(data.as_bytes()) {
                Ok(()) => ok(json!({})),
                Err(error) => fail(format!("追加失败：{path}：{error}")),
            },
            Err(error) => fail(format!("追加失败：{path}：{error}")),
        }
    }

    /// 判断路径是否存在（任何读取异常都视为不存在）。
    pub fn exists(path: String) -> Outcome {
        ok(json!({ "exists": Path::new(&path).exists() }))
    }

    /// 创建目录及其父目录（等价 `mkdir -p`）。
    pub fn mkdir(path: String) -> Outcome {
        match fs::create_dir_all(&path) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(format!("创建目录失败：{path}：{error}")),
        }
    }

    /// 复制文件（自动创建目标父目录）；目录复制返回失败。
    pub fn copy(from: String, to: String) -> Outcome {
        if let Err(error) = ensure_parent(&to) {
            return fail(format!("创建目录失败：{error}"));
        }
        if Path::new(&from).is_dir() {
            return fail(format!("复制失败：{from} 是目录，仅支持文件"));
        }
        match fs::copy(&from, &to) {
            Ok(_) => ok(json!({})),
            Err(error) => fail(format!("复制失败：{from} → {to}：{error}")),
        }
    }

    /// 移动/重命名文件（自动创建目标父目录）。
    pub fn move_path(from: String, to: String) -> Outcome {
        if let Err(error) = ensure_parent(&to) {
            return fail(format!("创建目录失败：{error}"));
        }
        match fs::rename(&from, &to) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(format!("移动失败：{from} → {to}：{error}")),
        }
    }

    // ── store：插件私有键值存储（每插件一个 JSON 文件，5 MB 配额） ────

    /// 读取一个键；不存在返回 null。`value` 是 JSON 字符串形式的原值。
    pub fn store_get(dir: String, owner: String, key: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        let bucket = read_bucket(&file);
        match bucket.get(&key) {
            Some(value) => ok(json!({ "value": value })),
            None => ok(json!({ "value": null })),
        }
    }

    /// 写入一个键；value 是 JSON 字符串（任意类型）。超限返回配额错误。
    pub fn store_set(dir: String, owner: String, key: String, value: String) -> Outcome {
        let parsed: Value = match serde_json::from_str(&value) {
            Ok(value) => value,
            Err(error) => return fail(format!("值不是合法 JSON：{error}")),
        };
        let file = bucket_file(&dir, &owner);
        match mutate_bucket(&file, |bucket| match bucket.as_object_mut() {
            Some(object) => {
                object.insert(key, parsed);
                Ok(())
            }
            None => Err(String::from("存储文件格式损坏")),
        }) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(error),
        }
    }

    /// 删除一个键；不存在无副作用。
    pub fn store_remove(dir: String, owner: String, key: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        match mutate_bucket(&file, |bucket| {
            if let Some(object) = bucket.as_object_mut() {
                object.remove(&key);
            }
            Ok(())
        }) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(error),
        }
    }

    /// 列出全部键。
    pub fn store_keys(dir: String, owner: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        let bucket = read_bucket(&file);
        let keys: Vec<String> = bucket.as_object().map(|object| object.keys().cloned().collect()).unwrap_or_default();
        ok(json!({ "keys": keys }))
    }

    /// 清空当前插件的全部键值。
    pub fn store_clear(dir: String, owner: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        match write_bucket(&file, &json!({})) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(error),
        }
    }

    // ── secrets：插件私有密钥（明文落盘，权限 0600） ──────────────────

    /// 读取一个密钥；不存在返回空串。
    pub fn secrets_get(dir: String, owner: String, key: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        let bucket = read_bucket(&file);
        let value = bucket.get(&key).and_then(|value| value.as_str()).unwrap_or("").to_string();
        ok(json!({ "value": value }))
    }

    /// 写入/覆盖一个密钥，并把文件权限设为仅当前用户可读写（0600）。
    pub fn secrets_set(dir: String, owner: String, key: String, value: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        match mutate_bucket(&file, |bucket| match bucket.as_object_mut() {
            Some(object) => {
                object.insert(key, json!(value));
                Ok(())
            }
            None => Err(String::from("密钥文件格式损坏")),
        }) {
            Ok(()) => {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
                }
                ok(json!({}))
            }
            Err(error) => fail(error),
        }
    }

    /// 删除一个密钥；不存在无副作用。
    pub fn secrets_remove(dir: String, owner: String, key: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        match mutate_bucket(&file, |bucket| {
            if let Some(object) = bucket.as_object_mut() {
                object.remove(&key);
            }
            Ok(())
        }) {
            Ok(()) => ok(json!({})),
            Err(error) => fail(error),
        }
    }

    /// 列出全部密钥名（不含值）。
    pub fn secrets_list(dir: String, owner: String) -> Outcome {
        let file = bucket_file(&dir, &owner);
        let bucket = read_bucket(&file);
        let keys: Vec<String> = bucket.as_object().map(|object| object.keys().cloned().collect()).unwrap_or_default();
        ok(json!({ "keys": keys }))
    }
}
