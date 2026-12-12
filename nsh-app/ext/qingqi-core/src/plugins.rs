//! 插件包能力：本地静态服务、`.nshplug` 安装与卸载、校验。
//!
//! 宿主不在运行期执行插件 JS（nsh 禁止字符串代码执行），插件是**静态 web 包**：
//! 由本模块起一个只监听 `127.0.0.1` 的静态服务，宿主用 `<WebView>` 把页面嵌进内联画布
//! 或独立窗口，能力调用经 postMessage 桥回到宿主 API。见 `docs/distribution.md`。
//!
//! 所有方法返回 `Outcome`：`ok` 为 false 时 `error` 是失败原因。


use crate::Outcome;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::thread;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

/// 静态服务句柄：端口一旦起好就不再变，避免页面地址漂移。
struct Served {
    port: u16,
    root: PathBuf,
}

static SERVER: Mutex<Option<Served>> = Mutex::new(None);

/// 记住上次监听的端口：端口稳定，插件页的 URL（http://127.0.0.1:<port>/…）
/// 才能跨重启命中 WebView 的资源缓存，而不是每次都重新下载、重新编译 wasm。
const PORT_FILE: &str = ".server-port";

/// 读上次的端口；没有或格式不对就当没有。
fn saved_port(root: &Path) -> Option<u16> {
    let text = fs::read_to_string(root.join(PORT_FILE)).ok()?;
    text.trim().parse::<u16>().ok().filter(|port| *port >= 1024)
}

/// 先试固定端口（缓存友好），被占用再退回系统分配。
fn bind_listener(preferred: Option<u16>) -> std::io::Result<TcpListener> {
    if let Some(port) = preferred {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            return Ok(listener);
        }
    }
    TcpListener::bind(("127.0.0.1", 0))
}

/// 把本次端口写回插件根目录；写失败不影响服务本身。
fn remember_port(root: &Path, port: u16) {
    let _ = fs::write(root.join(PORT_FILE), port.to_string());
}

/// 一次插件包操作的结果。

fn ok(value: Value) -> Outcome {
    Outcome { ok: true, error: String::new(), data: value.to_string() }
}

fn fail(message: impl Into<String>) -> Outcome {
    Outcome { ok: false, error: message.into(), data: String::new() }
}

/// 插件包能力：静态服务 + 安装 / 卸载 / 校验 / 下载。
pub struct Plugins;

impl Plugins {
    /// 起一个只监听 `127.0.0.1` 的静态服务，根目录为 `root`（通常是插件的安装根）。
    ///
    /// 重复调用返回同一个端口。返回 `{url, port, root}`；页面地址是 `url + "/<id>/web/index.html"`。
    pub fn serve(root: String) -> Outcome {
        let mut guard = SERVER.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(served) = guard.as_ref() {
            return ok(json!({
                "url": format!("http://127.0.0.1:{}", served.port),
                "port": served.port,
                "root": served.root.to_string_lossy(),
            }));
        }
        let dir = PathBuf::from(&root);
        if let Err(error) = fs::create_dir_all(&dir) {
            return fail(format!("创建插件目录失败：{root}：{error}"));
        }
        let root = match dir.canonicalize() {
            Ok(path) => path,
            Err(error) => return fail(format!("解析插件目录失败：{root}：{error}")),
        };
        let listener = match bind_listener(saved_port(&root)) {
            Ok(listener) => listener,
            Err(error) => return fail(format!("监听本地端口失败：{error}")),
        };
        let port = match listener.local_addr() {
            Ok(address) => address.port(),
            Err(error) => return fail(format!("读取本地端口失败：{error}")),
        };
        remember_port(&root, port);
        let served = Served { port, root: root.clone() };
        let serve_root = root.clone();
        thread::Builder::new()
            .name("qingqi-plugin-http".to_string())
            .spawn(move || {
                for stream in listener.incoming() {
                    let Ok(stream) = stream else { continue };
                    let root = serve_root.clone();
                    thread::spawn(move || {
                        // 单次请求失败不影响服务，忽略错误。
                        let _ = handle_request(stream, &root);
                    });
                }
            })
            .ok();
        *guard = Some(served);
        ok(json!({
            "url": format!("http://127.0.0.1:{port}"),
            "port": port,
            "root": root.to_string_lossy(),
        }))
    }

    /// 安装一个 `.nshplug`（zip）。解包到 `root/<id>/`，已存在同名插件时整体替换。
    ///
    /// 返回插件的 `{id, name, version, entry, dir}`；`plugin.json` 缺失或 id 非法时不落盘。
    pub fn install(package: String, root: String) -> Outcome {
        let source = PathBuf::from(&package);
        if !source.is_file() {
            return fail(format!("插件包不存在：{package}"));
        }
        let root_dir = PathBuf::from(&root);
        if let Err(error) = fs::create_dir_all(&root_dir) {
            return fail(format!("创建插件目录失败：{root}：{error}"));
        }
        let file = match fs::File::open(&source) {
            Ok(file) => file,
            Err(error) => return fail(format!("打开插件包失败：{package}：{error}")),
        };
        let mut archive = match zip::ZipArchive::new(file) {
            Ok(archive) => archive,
            Err(error) => return fail(format!("插件包不是有效的 zip：{error}")),
        };

        // 1) 先读 plugin.json：要在落盘前拿到 id，失败时什么都不写。
        let meta = match read_manifest(&mut archive) {
            Ok(meta) => meta,
            Err(error) => return fail(error),
        };
        let id = meta["id"].as_str().unwrap_or("").to_string();
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_') {
            return fail(format!("plugin.json 的 id 非法：{id}"));
        }

        // 2) 解到临时目录，成功后再换名，避免半成品占着正式目录。
        let staging = root_dir.join(format!(".staging-{id}"));
        let target = root_dir.join(&id);
        let _ = fs::remove_dir_all(&staging);
        if let Err(error) = fs::create_dir_all(&staging) {
            return fail(format!("创建临时目录失败：{error}"));
        }
        if let Err(error) = extract(&mut archive, &staging) {
            let _ = fs::remove_dir_all(&staging);
            return fail(error);
        }
        if !staging.join("plugin.json").is_file() {
            let _ = fs::remove_dir_all(&staging);
            return fail("插件包里没有 plugin.json");
        }
        // 3) 压平多包一层的布局：`nsh package --out X` 会把产物放进 `X/<appId>/`，
        //    而 entry 写的是 `web/index.html`，不归一会 404（页面全白）。
        let entry = meta["entry"].as_str().unwrap_or("web/index.html").to_string();
        if let Err(error) = hoist(&staging, &entry) {
            let _ = fs::remove_dir_all(&staging);
            return fail(error);
        }
        if !staging.join(&entry).is_file() {
            let _ = fs::remove_dir_all(&staging);
            return fail(format!("插件包里没有入口文件 {entry}"));
        }
        if target.exists() {
            let _ = fs::remove_dir_all(&target);
        }
        if let Err(error) = fs::rename(&staging, &target) {
            let _ = fs::remove_dir_all(&staging);
            return fail(format!("安装到 {target:?} 失败：{error}"));
        }
        ok(json!({
            "id": id,
            "name": meta["name"].clone(),
            "version": meta["version"].clone(),
            "entry": entry,
            "dir": target.to_string_lossy(),
        }))
    }

    /// 卸载一个插件：删掉 `root/<id>`。不存在也算成功（幂等）。
    pub fn remove(root: String, id: String) -> Outcome {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_') {
            return fail(format!("插件 id 非法：{id}"));
        }
        let target = PathBuf::from(&root).join(&id);
        if target.exists() {
            if let Err(error) = fs::remove_dir_all(&target) {
                return fail(format!("删除 {target:?} 失败：{error}"));
            }
        }
        ok(json!({ "id": id }))
    }

    /// 列出已安装插件（读每个目录的 `plugin.json`）。坏包跳过，不影响其它插件。
    pub fn list(root: String) -> Outcome {
        let root_dir = PathBuf::from(&root);
        let mut items: Vec<Value> = Vec::new();
        let entries = match fs::read_dir(&root_dir) {
            Ok(entries) => entries,
            Err(_) => return ok(json!({ "items": items })),
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let manifest = dir.join("plugin.json");
            let Ok(text) = fs::read_to_string(&manifest) else { continue };
            let Ok(meta) = serde_json::from_str::<Value>(&text) else { continue };
            let id = meta["id"].as_str().unwrap_or("").to_string();
            if id.is_empty() {
                continue;
            }
            items.push(json!({
                "id": id,
                "name": meta["name"].clone(),
                "version": meta["version"].clone(),
                "entry": meta["entry"].as_str().unwrap_or("web/index.html"),
                "description": meta["description"].clone(),
                "icon": meta["icon"].clone(),
                "keywords": meta["keywords"].clone(),
                "features": meta["features"].clone(),
                "form": meta["form"].clone(),
                "window": meta["window"].clone(),
                "dir": dir.to_string_lossy(),
            }));
        }
        items.sort_by(|a, b| a["id"].as_str().unwrap_or("").cmp(b["id"].as_str().unwrap_or("")));
        ok(json!({ "items": items }))
    }

    /// 计算文件的 sha256（十六进制小写），用于插件包校验。
    pub fn sha256(path: String) -> Outcome {
        let mut file = match fs::File::open(&path) {
            Ok(file) => file,
            Err(error) => return fail(format!("打开文件失败：{path}：{error}")),
        };
        let mut hasher = Sha256::new();
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            match file.read(&mut buffer) {
                Ok(0) => break,
                Ok(read) => hasher.update(&buffer[..read]),
                Err(error) => return fail(format!("读取文件失败：{path}：{error}")),
            }
        }
        ok(json!({ "sha256": format!("{:x}", hasher.finalize()) }))
    }

    /// 下载到本地文件（流式写入），返回 `{bytes, sha256}`。失败时不留半截文件。
    ///
    /// `sha256` 传非空时做校验，不匹配返回 ok=false 并删掉下载的文件。
    pub async fn download(url: String, target: String, sha256: String) -> Outcome {
        let client = match reqwest::Client::builder().timeout(std::time::Duration::from_secs(600)).build() {
            Ok(client) => client,
            Err(error) => return fail(format!("创建 HTTP 客户端失败：{error}")),
        };
        let response = match client.get(&url).send().await {
            Ok(response) => response,
            Err(error) => return fail(format!("下载失败：{url}：{error}")),
        };
        if !response.status().is_success() {
            return fail(format!("下载失败：{url}：HTTP {}", response.status().as_u16()));
        }
        if let Some(parent) = Path::new(&target).parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut file = match fs::File::create(&target) {
            Ok(file) => file,
            Err(error) => return fail(format!("创建文件失败：{target}：{error}")),
        };
        let mut hasher = Sha256::new();
        let mut bytes: u64 = 0;
        let mut response = response;
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    hasher.update(&chunk);
                    bytes += chunk.len() as u64;
                    if let Err(error) = file.write_all(&chunk) {
                        let _ = fs::remove_file(&target);
                        return fail(format!("写入文件失败：{target}：{error}"));
                    }
                }
                Ok(None) => break,
                Err(error) => {
                    let _ = fs::remove_file(&target);
                    return fail(format!("下载中断：{url}：{error}"));
                }
            }
        }
        let digest = format!("{:x}", hasher.finalize());
        if !sha256.is_empty() && !digest.eq_ignore_ascii_case(&sha256) {
            let _ = fs::remove_file(&target);
            return fail(format!("插件包校验失败：期望 {sha256}，实际 {digest}"));
        }
        ok(json!({ "bytes": bytes, "sha256": digest }))
    }
}

/// 读 zip 里的 `plugin.json`（允许包内多一层根目录）。
fn read_manifest(archive: &mut zip::ZipArchive<fs::File>) -> Result<Value, String> {
    let mut name = None;
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(|error| format!("读取插件包失败：{error}"))?;
        let path = file.name().to_string();
        if path == "plugin.json" || path.ends_with("/plugin.json") {
            name = Some(path);
            break;
        }
    }
    let Some(name) = name else {
        return Err("插件包里没有 plugin.json".to_string());
    };
    let mut file = archive.by_name(&name).map_err(|error| format!("读取 plugin.json 失败：{error}"))?;
    let mut text = String::new();
    file.read_to_string(&mut text).map_err(|error| format!("读 plugin.json 失败：{error}"))?;
    serde_json::from_str::<Value>(&text).map_err(|error| format!("plugin.json 不是合法 JSON：{error}"))
}

/// 解包到 `target`：去掉共同的根目录前缀，拒绝绝对路径与 `..`。
fn extract(archive: &mut zip::ZipArchive<fs::File>, target: &Path) -> Result<(), String> {
    // 包内常见两种布局：`plugin.json + web/…` 或 `包名/plugin.json + 包名/web/…`。
    let prefix = common_prefix(archive);
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|error| format!("读取插件包失败：{error}"))?;
        let raw = entry.name().to_string();
        let relative = match prefix.as_deref() {
            Some(prefix) => raw.strip_prefix(prefix).unwrap_or(&raw).trim_start_matches('/'),
            None => raw.as_str(),
        };
        if relative.is_empty() {
            continue;
        }
        let safe = match sanitize(relative) {
            Some(path) => path,
            None => continue,
        };
        let destination = target.join(safe);
        if entry.is_dir() {
            let _ = fs::create_dir_all(&destination);
            continue;
        }
        if let Some(parent) = destination.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut out = fs::File::create(&destination).map_err(|error| format!("写入 {destination:?} 失败：{error}"))?;
        std::io::copy(&mut entry, &mut out).map_err(|error| format!("解包 {destination:?} 失败：{error}"))?;
    }
    Ok(())
}

/// 若所有条目都在同一个顶层目录下，返回该目录前缀（含末尾 `/`）。
fn common_prefix(archive: &mut zip::ZipArchive<fs::File>) -> Option<String> {
    let mut prefix: Option<String> = None;
    for index in 0..archive.len() {
        let Ok(entry) = archive.by_index(index) else { return None };
        let name = entry.name().trim_start_matches('/').to_string();
        if name.is_empty() {
            continue;
        }
        let head = name.split('/').next()?.to_string();
        if !name.contains('/') {
            // 顶层就有文件 → 没有共同前缀
            return None;
        }
        match &prefix {
            None => prefix = Some(head),
            Some(existing) if *existing == head => {}
            Some(_) => return None,
        }
    }
    prefix.map(|head| format!("{head}/"))
}

/// 压平「多包一层」的目录：`web/<appId>/…` 或 `<appId>/web/…` 都归一到 `web/…`。
///
/// `nsh package --out X` 会把站点写进 `X/<appId>/`，而插件包的 `plugin.json` 声明
/// `entry: "web/index.html"`。不压平就是 404 —— 页面全白、也没有任何报错。
///
/// 判据是「入口文件在不在」：不在就往下探一层，直到只剩单个子目录为止（最多三层）。
fn hoist(staging: &Path, entry: &str) -> Result<(), String> {
    let entry_path = Path::new(entry);
    for _ in 0..3 {
        if staging.join(entry_path).is_file() {
            return Ok(());
        }
        let parent_rel = entry_path.parent().unwrap_or(Path::new(""));
        let wanted = staging.join(parent_rel);
        // 入口的父目录还不存在时（`<appId>/web/…` 这类布局），从根目录找那一层。
        let parent = if wanted.is_dir() { wanted } else { staging.to_path_buf() };
        let Ok(children) = fs::read_dir(&parent) else { return Ok(()) };
        let items: Vec<PathBuf> = children.flatten().map(|item| item.path()).collect();
        if items.len() != 1 || !items[0].is_dir() {
            return Ok(());
        }
        let inner = items[0].clone();
        let Ok(inner_items) = fs::read_dir(&inner) else { return Ok(()) };
        let mut moved = false;
        for item in inner_items.flatten() {
            let from = item.path();
            let Some(name) = from.file_name().map(|name| name.to_os_string()) else { continue };
            let to = parent.join(&name);
            fs::rename(&from, &to).map_err(|error| format!("整理插件目录失败：{error}"))?;
            moved = true;
        }
        let _ = fs::remove_dir_all(&inner);
        if !moved {
            return Ok(());
        }
    }
    Ok(())
}

/// 拒绝绝对路径、`..` 与盘符，返回安全的相对路径。
fn sanitize(name: &str) -> Option<PathBuf> {
    let path = Path::new(name);
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() { None } else { Some(out) }
}

/// 请求的相对路径里有没有隐藏文件 / 目录（`.server-port`、`.staging-*` 不对外）。
fn hidden_path(path: &Path) -> bool {
    path.components().any(|component| match component {
        Component::Normal(part) => part.to_string_lossy().starts_with('.'),
        _ => false,
    })
}

/// 给静态资源选缓存策略。
///
/// 插件站点的 JS / wasm / css 都由内容哈希命名：文件名变了内容才会变，
/// 可以长期缓存；入口 `index.html` 必须每次回源，插件升级后才不会停在旧版本。
/// 固定端口（见 [`PORT_FILE`]）+ 这里的响应头，第二次打开插件时 WebView
/// 可以直接复用磁盘缓存，不用重新下载 4 MB 的 wasm。
fn cache_of(path: &Path) -> &'static str {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return "no-cache";
    };
    if name.to_ascii_lowercase().ends_with(".html") {
        return "no-cache";
    }
    let stem = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or("");
    let hash = stem.rsplit_once('.').map(|(_, hash)| hash).unwrap_or("");
    let hashed = (8..=24).contains(&hash.len()) && hash.bytes().all(|byte| byte.is_ascii_hexdigit());
    if hashed {
        "public, max-age=31536000, immutable"
    } else {
        "public, max-age=3600"
    }
}

/// 处理一次静态文件请求：只认 GET / HEAD，路径解析限制在 root 内。
fn handle_request(mut stream: TcpStream, root: &Path) -> std::io::Result<()> {
    // 读到请求头结束为止：只读一次会把剩余字节留在内核缓冲里，
    // 关闭时内核发 RST，WKWebView 报「The network connection was lost」。
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
    let mut raw: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        raw.extend_from_slice(&chunk[..read]);
        if raw.windows(4).any(|window| window == b"\r\n\r\n") || raw.len() > 64 * 1024 {
            break;
        }
    }
    if raw.is_empty() {
        return Ok(());
    }
    let request = String::from_utf8_lossy(&raw);
    let mut lines = request.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let head_only = method.eq_ignore_ascii_case("HEAD");
    if !method.eq_ignore_ascii_case("GET") && !head_only {
        return respond(&mut stream, 405, "text/plain; charset=utf-8", b"method not allowed", true, "no-store");
    }

    // 去掉 query 与 fragment，做百分号解码，再挡目录穿越。
    let path_part = raw_path.split(['?', '#']).next().unwrap_or("/");
    let decoded = percent_decode(path_part);

    // URL 路径总以 `/` 开头，先去掉再交给 sanitize（它只接受相对路径）。
    let trimmed = decoded.trim_start_matches('/');
    let relative = if trimmed.is_empty() {
        PathBuf::from("index.html")
    } else {
        match sanitize(trimmed) {
            Some(path) => path,
            None => return respond(&mut stream, 400, "text/plain; charset=utf-8", b"bad path", true, "no-store"),
        }
    };
    let mut file_path = root.join(&relative);
    if hidden_path(&relative) {
        return respond(&mut stream, 404, "text/plain; charset=utf-8", b"not found", true, "no-store");
    }
    if file_path.is_dir() {
        file_path = file_path.join("index.html");
    }
    let canonical = match file_path.canonicalize() {
        Ok(path) => path,
        Err(_) => return respond(&mut stream, 404, "text/plain; charset=utf-8", b"not found", true, "no-store"),
    };
    if !canonical.starts_with(root) {
        return respond(&mut stream, 403, "text/plain; charset=utf-8", b"forbidden", true, "no-store");
    }
    let bytes = match fs::read(&canonical) {
        Ok(bytes) => bytes,
        Err(_) => return respond(&mut stream, 404, "text/plain; charset=utf-8", b"not found", true, "no-store"),
    };
    let mime = mime_of(&canonical);
    respond(&mut stream, 200, mime, &bytes, head_only, cache_of(&canonical))
}

/// 回一个最小响应：带 Content-Length 与 no-store，写完即关。
fn respond(
    stream: &mut TcpStream,
    status: u16,
    mime: &str,
    body: &[u8],
    head_only: bool,
    cache: &str,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "OK",
    };
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: {cache}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    if !head_only {
        stream.write_all(body)?;
    }
    stream.flush()?;
    // 先半关写端再读空，避免带着未读数据 close 触发 RST。
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let mut sink = [0u8; 1024];
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_millis(200)));
    while let Ok(read) = stream.read(&mut sink) {
        if read == 0 {
            break;
        }
    }
    Ok(())
}

/// 百分号解码（只处理 `%XX`，其余原样保留）。
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = &input[index + 1..index + 3];
            if let Ok(value) = u8::from_str_radix(hex, 16) {
                out.push(value);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// 按扩展名给 Content-Type：插件站点的资源类型就这几种。
fn mime_of(path: &Path) -> &'static str {
    match path.extension().and_then(|value| value.to_str()).unwrap_or("") {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpStream;

    /// 静态服务能返回 index.html（这条链路错了 WebView 就报连接中断）。
    #[test]
    fn serves_index_html() {
        let root = std::env::temp_dir().join("qingqi-plugin-http-test");
        let _ = fs::remove_dir_all(&root);
        let web = root.join("demo/web");
        fs::create_dir_all(&web).unwrap();
        fs::write(web.join("index.html"), "<h1>hi</h1>").unwrap();

        let out = Plugins::serve(root.to_string_lossy().into_owned());
        assert!(out.ok, "{}", out.error);
        let data: Value = serde_json::from_str(&out.data).unwrap();
        let port = data["port"].as_u64().unwrap() as u16;

        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(b"GET /demo/web/index.html HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n").unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200 OK"), "{response}");
        assert!(response.ends_with("<h1>hi</h1>"), "{response}");
    }

    /// 打包器多包一层时（`web/<appId>/index.html`）要压平成 `web/index.html`。
    #[test]
    fn hoists_nested_build_dir() {
        let root = std::env::temp_dir().join("qingqi-plugin-hoist-test");
        let _ = fs::remove_dir_all(&root);
        // 布局：plugin.json + web/com.demo.app/{index.html, app.js}
        let nested = root.join("web/com.demo.app");
        fs::create_dir_all(&nested).unwrap();
        fs::write(root.join("plugin.json"), "{}").unwrap();
        fs::write(nested.join("index.html"), "<h1>nested</h1>").unwrap();
        fs::write(nested.join("app.js"), "1;").unwrap();

        hoist(&root, "web/index.html").unwrap();
        assert!(root.join("web/index.html").is_file());
        assert!(root.join("web/app.js").is_file());
        assert!(!root.join("web/com.demo.app").exists());
    }

    /// 已经压平的目录不动（避免误把插件的静态资源目录当容器搬走）。
    #[test]
    fn hoist_leaves_flat_layout_alone() {
        let root = std::env::temp_dir().join("qingqi-plugin-flat-test");
        let _ = fs::remove_dir_all(&root);
        let web = root.join("web");
        fs::create_dir_all(web.join("assets")).unwrap();
        fs::write(web.join("index.html"), "<h1>flat</h1>").unwrap();
        fs::write(web.join("assets/logo.svg"), "<svg/>").unwrap();

        hoist(&root, "web/index.html").unwrap();
        assert!(root.join("web/index.html").is_file());
        assert!(root.join("web/assets/logo.svg").is_file());
    }

    /// 内容哈希资源长期缓存，入口页每次回源；端口文件等隐藏路径不对外。
    #[test]
    fn caches_hashed_assets_and_keeps_entry_fresh() {
        assert_eq!(
            cache_of(Path::new("/p/web/app.a0da23221d.js")),
            "public, max-age=31536000, immutable"
        );
        assert_eq!(
            cache_of(Path::new("/p/web/nsh.3ba3676485.wasm")),
            "public, max-age=31536000, immutable"
        );
        assert_eq!(cache_of(Path::new("/p/web/index.html")), "no-cache");
        assert!(hidden_path(Path::new(".server-port")));
        assert!(!hidden_path(Path::new("com.demo/web/index.html")));
    }

    /// 端口写回后能读出来，下次启动继续用同一个 URL。
    #[test]
    fn remembers_the_server_port() {
        let root = std::env::temp_dir().join("qingqi-plugin-port-test");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        assert_eq!(saved_port(&root), None);
        remember_port(&root, 43123);
        assert_eq!(saved_port(&root), Some(43123));
    }
}
