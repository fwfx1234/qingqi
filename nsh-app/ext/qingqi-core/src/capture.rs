//! 本地 HTTP 抓包代理：监听 127.0.0.1，转发明文 HTTP 并记录请求 / 响应。
//! HTTPS 走 CONNECT 隧道：能记录目标主机与隧道流量，但不做证书 MITM，因此看不到密文内容。
//! 报文解析工具在 `http` 子模块，本文件负责状态、规则与代理循环。

mod http;
mod tls;

use http::{find_subslice, header_value, parse_request, read_headers, split_host_port};
use rustls::ServerConnection;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub struct Entry {
    pub id: u64,
    pub method: String,
    pub host: String,
    pub path: String,
    pub status: u32,
    pub size: u32,
    pub time_ms: u32,
    pub scheme: String,
    pub request_headers: String,
    pub response_headers: String,
    pub request_body: String,
    pub response_body: String,
    pub note: String,
}

/// 一条规则（设计稿 s06c 的规则层）：Mock / 重写 / 拦截 共用一套匹配字段。
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Rule {
    /// 自增 id。
    pub id: u64,
    /// `mock` 直接回包、`rewrite` 改目标地址、`block` 直接拒绝。
    pub kind: String,
    /// URL 匹配模式：`*` 或空表示全部，否则按子串 / 通配符匹配。
    pub pattern: String,
    /// 限定方法；空串表示任意。
    pub method: String,
    /// 是否启用。
    pub enabled: bool,
    /// `mock` 用的状态码。
    pub status: u32,
    /// `mock` 用的响应体。
    pub body: String,
    /// `rewrite` 用的目标地址（可只写 host，也可写完整 URL）。
    pub target: String,
    /// 命中次数。
    pub hits: u32,
}

/// 断点：一条被挂起、等待人工放行的请求。
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Pending {
    /// 挂起 id，放行时回传这个值。
    pub id: u64,
    /// 命中的规则 id。
    pub rule_id: u64,
    /// 请求方法。
    pub method: String,
    /// 完整 URL。
    pub url: String,
    /// 目标主机。
    pub host: String,
    /// 请求路径。
    pub path: String,
    /// 原始请求头。
    pub headers: String,
    /// 请求体（最多 4 KB）。
    pub body: String,
}

/// 人工对断点的处置。
#[derive(Debug, Clone)]
struct Decision {
    /// `continue` 放行转发、`abort` 直接拒绝、`mock` 用自定义回包。
    action: String,
    /// `mock` 用的状态码。
    status: u32,
    /// `mock` 用的响应体。
    body: String,
}

#[derive(Default)]
struct State {
    entries: Vec<Entry>,
    next_id: u64,
    running: bool,
    port: u16,
    error: String,
    started_at: u64,
    rules: Vec<Rule>,
    next_rule_id: u64,
    /// 弱网：每条请求转发前的延迟（毫秒）。
    delay_ms: u32,
    /// 挂起中的断点请求。
    pending: Vec<Pending>,
    /// 已下发的处置决定（请求线程轮询后取走）。
    decisions: Vec<(u64, Decision)>,
    next_pending_id: u64,
    /// HTTPS 解密（MITM）开关：默认关闭，用户安装 CA 证书后才应开启。
    https_decrypt: bool,
}

static STATE: Mutex<State> = Mutex::new(State {
    entries: Vec::new(),
    next_id: 1,
    running: false,
    port: 0,
    error: String::new(),
    started_at: 0,
    rules: Vec::new(),
    next_rule_id: 1,
    delay_ms: 0,
    pending: Vec::new(),
    decisions: Vec::new(),
    next_pending_id: 1,
    https_decrypt: false,
});
static STOP: AtomicBool = AtomicBool::new(false);

fn state() -> std::sync::MutexGuard<'static, State> {
    match STATE.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

pub struct Status {
    pub running: bool,
    pub port: u16,
    pub count: u32,
    pub https_decrypt: bool,
    pub error: String,
}

pub fn status() -> Status {
    let guard = state();
    Status {
        running: guard.running,
        port: guard.port,
        count: guard.entries.len() as u32,
        https_decrypt: guard.https_decrypt,
        error: guard.error.clone(),
    }
}

pub fn list() -> Vec<Entry> {
    state().entries.clone()
}

pub fn clear() {
    let mut guard = state();
    guard.entries.clear();
}

/// 修改一条记录的备注；返回是否找到该记录。
pub fn set_note(id: u64, note: String) -> bool {
    let mut guard = state();
    if let Some(entry) = guard.entries.iter_mut().find(|entry| entry.id == id) {
        entry.note = note;
        true
    } else {
        false
    }
}

/// 全部规则（按添加顺序）。
pub fn rules() -> Vec<Rule> {
    state().rules.clone()
}

/// 新增一条规则，返回它（带分配好的 id）。
pub fn add_rule(kind: String, pattern: String, method: String, status: u32, body: String, target: String) -> Rule {
    let mut guard = state();
    let id = guard.next_rule_id;
    guard.next_rule_id += 1;
    let rule = Rule { id, kind, pattern, method: method.to_uppercase(), enabled: true, status, body, target, hits: 0 };
    guard.rules.push(rule.clone());
    rule
}

/// 删除一条规则。
pub fn remove_rule(id: u64) {
    let mut guard = state();
    guard.rules.retain(|rule| rule.id != id);
}

/// 清空全部规则。
pub fn clear_rules() {
    let mut guard = state();
    guard.rules.clear();
    guard.pending.clear();
    guard.decisions.clear();
}

/// 启用 / 停用一条规则。
pub fn toggle_rule(id: u64, enabled: bool) {
    let mut guard = state();
    if let Some(rule) = guard.rules.iter_mut().find(|rule| rule.id == id) {
        rule.enabled = enabled;
    }
}

/// 设置弱网延迟（毫秒，0 表示关闭）。
pub fn set_delay(ms: u32) {
    state().delay_ms = ms;
}

/// 当前弱网延迟。
pub fn delay() -> u32 {
    state().delay_ms
}

/// 开启 / 关闭 HTTPS 解密（MITM）。关闭时 CONNECT 走原样隧道，不解密内容。
pub fn set_https_decrypt(enabled: bool) {
    state().https_decrypt = enabled;
}

/// 当前 HTTPS 解密是否开启。
pub fn https_decrypt() -> bool {
    state().https_decrypt
}

/// 导出 MITM 根证书 PEM；用户需安装到系统钥匙串并设为信任，浏览器才接受叶证书。
pub fn ca_pem() -> String {
    tls::ca_pem()
}

/// 模式匹配：空串 / `*` 命中一切，其余按 `*` 通配符或子串匹配。
fn pattern_matches(pattern: &str, url: &str) -> bool {
    let pattern = pattern.trim();
    if pattern.is_empty() || pattern == "*" {
        return true;
    }
    if !pattern.contains('*') {
        return url.contains(pattern);
    }
    let anchored_start = !pattern.starts_with('*');
    let anchored_end = !pattern.ends_with('*');
    let parts: Vec<&str> = pattern.split('*').filter(|part| !part.is_empty()).collect();
    if parts.is_empty() {
        return true;
    }
    let mut cursor = 0usize;
    for (index, part) in parts.iter().enumerate() {
        let from = if index == 0 && anchored_start { 0 } else { cursor };
        match url[from.min(url.len())..].find(part) {
            Some(offset) => cursor = from + offset + part.len(),
            None => return false,
        }
    }
    if anchored_end {
        let tail = parts.last().copied().unwrap_or("");
        url.ends_with(tail)
    } else {
        true
    }
}

/// 命中第一条启用且方法 / URL 都匹配的规则。
fn match_rule(guard: &State, method: &str, url: &str) -> Option<Rule> {
    guard
        .rules
        .iter()
        .find(|rule| {
            rule.enabled
                && (rule.method.is_empty() || rule.method.eq_ignore_ascii_case(method))
                && pattern_matches(&rule.pattern, url)
        })
        .cloned()
}

/// 记账命中次数。
fn bump_hits(id: u64) {
    let mut guard = state();
    if let Some(rule) = guard.rules.iter_mut().find(|rule| rule.id == id) {
        rule.hits += 1;
    }
}

/// 当前挂起中的断点请求（按挂起顺序）。
pub fn pending() -> Vec<Pending> {
    state().pending.clone()
}

/// 下发对一条挂起请求的处置；`action` 取 `continue` / `abort` / `mock`。
pub fn decide(id: u64, action: String, status: u32, body: String) {
    let mut guard = state();
    guard.decisions.retain(|(item, _)| *item != id);
    guard.decisions.push((id, Decision { action, status, body }));
}

pub fn stop() {
    STOP.store(true, Ordering::SeqCst);
    let mut guard = state();
    guard.running = false;
    // 停掉代理后挂起的断点没有界面可处置，直接清掉，让请求线程走超时分支退出。
    guard.pending.clear();
    guard.decisions.clear();
}

pub fn start(port: u16) -> Status {
    stop();
    STOP.store(false, Ordering::SeqCst);
    let base = if port == 0 { 8899 } else { port };
    // 并行跑的多个窗口 / 上一个刚停掉的监听线程会占住端口：
    // 先在原端口上重试，仍被占用就顺延到相邻端口，并把实际端口回报给界面。
    let mut bound = None;
    let mut actual = base;
    'ports: for offset in 0..20u16 {
        let candidate = base.saturating_add(offset);
        for attempt in 0..6 {
            match TcpListener::bind(("127.0.0.1", candidate)) {
                Ok(listener) => {
                    bound = Some(listener);
                    actual = candidate;
                    break 'ports;
                }
                Err(_) if attempt < 5 => std::thread::sleep(Duration::from_millis(30)),
                Err(_) => break,
            }
        }
    }
    let listener = match bound {
        Some(listener) => listener,
        None => {
            let mut guard = state();
            guard.error = format!("端口 {base} 及其相邻端口均无法监听");
            guard.running = false;
            guard.port = base;
            return Status {
                running: false,
                port: base,
                count: guard.entries.len() as u32,
                https_decrypt: guard.https_decrypt,
                error: guard.error.clone(),
            };
        }
    };
    listener.set_nonblocking(true).ok();
    {
        let mut guard = state();
        guard.running = true;
        guard.port = actual;
        guard.error.clear();
        guard.started_at =
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    }
    std::thread::spawn(move || {
        loop {
            if STOP.load(Ordering::SeqCst) {
                break;
            }
            match listener.accept() {
                Ok((stream, _)) => {
                    std::thread::spawn(move || {
                        let _ = handle(stream);
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
    });
    status()
}

fn record(mut entry: Entry) {
    let mut guard = state();
    entry.id = guard.next_id;
    guard.next_id += 1;
    guard.entries.insert(0, entry);
    if guard.entries.len() > 1000 {
        guard.entries.truncate(1000);
    }
}

fn handle(mut client: TcpStream) -> std::io::Result<()> {
    let started = Instant::now();
    // read_headers 已泛化给明文 / TLS 共用，socket 级读超时在这里设（15 秒）。
    client.set_read_timeout(Some(Duration::from_secs(15))).ok();
    let (head, rest) = match read_headers(&mut client) {
        Some(value) => value,
        None => return Ok(()),
    };
    let (method, target, _version, raw_head) = match parse_request(&head) {
        Some(value) => value,
        None => return Ok(()),
    };

    if method.eq_ignore_ascii_case("CONNECT") {
        let (host, port) = split_host_port(&target, 443);
        // 用户开启 HTTPS 解密（且已安装 CA）时，在构建了一个 MITM 会话：
        // 本地终止 TLS、读出明文，再转发给真实上游。未开启则保持原样隧道。
        if state().https_decrypt {
            return handle_mitm(client, &host, &raw_head, started);
        }
        let mut upstream = TcpStream::connect((host.as_str(), port))?;
        client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")?;
        record(Entry {
            id: 0,
            method: "CONNECT".to_string(),
            host: host.clone(),
            path: target.clone(),
            status: 200,
            size: 0,
            time_ms: started.elapsed().as_millis() as u32,
            scheme: "https".to_string(),
            request_headers: raw_head,
            response_headers: String::new(),
            request_body: String::new(),
            response_body: String::new(),
            note: "HTTPS 隧道（未解密，点上方「HTTPS 解密」并信任 CA 后可看明文）".to_string(),
        });
        let mut upstream_clone = upstream.try_clone()?;
        let mut client_clone = client.try_clone()?;
        let up = std::thread::spawn(move || {
            let _ = std::io::copy(&mut client, &mut upstream_clone);
        });
        let _ = std::io::copy(&mut upstream, &mut client_clone);
        let _ = up.join();
        return Ok(());
    }

    let scheme = if target.starts_with("http://") { "http" } else { "https" };
    let absolute = target.starts_with("http://") || target.starts_with("https://");
    let without_scheme = target.strip_prefix("http://").or_else(|| target.strip_prefix("https://")).unwrap_or(&target);
    let (host_header, path) = if absolute {
        match without_scheme.split_once('/') {
            Some((host, rest)) => (host.to_string(), format!("/{rest}")),
            None => (without_scheme.to_string(), "/".to_string()),
        }
    } else {
        (header_value(&head, "host").unwrap_or_else(|| "unknown".to_string()), target.clone())
    };
    let (mut host, mut port) = split_host_port(&host_header, if scheme == "https" { 443 } else { 80 });
    let mut path = path;
    let content_length = header_value(&head, "content-length").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
    let mut body = rest;
    while body.len() < content_length {
        let mut chunk = [0u8; 8192];
        match client.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => body.extend_from_slice(&chunk[..read]),
            Err(_) => break,
        }
    }

    // 规则层（设计稿 s06c）：先匹配，再决定直接回包 / 改目标 / 拒绝 / 挂起。
    let url = format!("{scheme}://{host_header}{path}");
    let mut breakpoint_note: Option<String> = None;
    let rule = {
        let guard = state();
        match_rule(&guard, &method, &url)
    };
    let delay_ms = state().delay_ms;
    if delay_ms > 0 {
        // 弱网：转发前压一段延迟（0 ms 时跳过）。
        std::thread::sleep(Duration::from_millis(delay_ms.min(10_000) as u64));
    }
    if let Some(rule) = rule.clone() {
        bump_hits(rule.id);
        if rule.kind == "block" {
            let body: &[u8] = b"blocked by qingqi capture rule";
            let _ = client.write_all(
                format!(
                    "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                )
                .as_bytes(),
            );
            let _ = client.write_all(body);
            let _ = client.flush();
            record(Entry {
                id: 0,
                method: method.clone(),
                host: host.clone(),
                path: path.clone(),
                status: 403,
                size: body.len() as u32,
                time_ms: started.elapsed().as_millis() as u32,
                scheme: scheme.to_string(),
                request_headers: raw_head,
                response_headers: "HTTP/1.1 403 Forbidden".to_string(),
                request_body: String::from_utf8_lossy(body).to_string(),
                response_body: String::new(),
                note: format!("命中规则 #{0}：拦截", rule.id),
            });
            return Ok(());
        }
        if rule.kind == "mock" {
            let status = if rule.status == 0 { 200 } else { rule.status };
            let body = rule.body.clone().into_bytes();
            let _ = client.write_all(
                format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                )
                .as_bytes(),
            );
            let _ = client.write_all(&body);
            let _ = client.flush();
            record(Entry {
                id: 0,
                method: method.clone(),
                host: host.clone(),
                path: path.clone(),
                status,
                size: body.len() as u32,
                time_ms: started.elapsed().as_millis() as u32,
                scheme: scheme.to_string(),
                request_headers: raw_head,
                response_headers: format!("HTTP/1.1 {status} OK (mock)"),
                request_body: String::new(),
                response_body: String::from_utf8_lossy(&body).to_string(),
                note: format!("命中规则 #{}：Mock 回包", rule.id),
            });
            return Ok(());
        }
        if rule.kind == "breakpoint" {
            // 断点：把请求挂起，等界面点「放行 / 中断 / 改写回包」。
            // 每条连接都在自己的线程里，这里阻塞不会拖住其它连接。
            let pending_id = {
                let mut guard = state();
                let id = guard.next_pending_id;
                guard.next_pending_id += 1;
                guard.pending.push(Pending {
                    id,
                    rule_id: rule.id,
                    method: method.clone(),
                    url: url.clone(),
                    host: host.clone(),
                    path: path.clone(),
                    headers: raw_head.clone(),
                    body: String::from_utf8_lossy(&body).to_string(),
                });
                id
            };
            let deadline = Instant::now() + Duration::from_secs(60);
            let mut decision: Option<Decision> = None;
            loop {
                if Instant::now() >= deadline || STOP.load(Ordering::SeqCst) {
                    break;
                }
                let taken = {
                    let mut guard = state();
                    guard
                        .decisions
                        .iter()
                        .position(|(item, _)| *item == pending_id)
                        .map(|index| guard.decisions.remove(index).1)
                };
                if let Some(decision_value) = taken {
                    decision = Some(decision_value);
                    break;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            {
                let mut guard = state();
                guard.pending.retain(|item| item.id != pending_id);
            }
            let body_text = String::from_utf8_lossy(&body).to_string();
            match decision.as_ref().map(|item| item.action.as_str()) {
                Some("abort") => {
                    let payload: &[u8] = b"aborted by qingqi breakpoint";
                    let _ = client.write_all(
                        format!(
                            "HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            payload.len()
                        )
                        .as_bytes(),
                    );
                    let _ = client.write_all(payload);
                    let _ = client.flush();
                    record(Entry {
                        id: 0,
                        method: method.clone(),
                        host: host.clone(),
                        path: path.clone(),
                        status: 403,
                        size: payload.len() as u32,
                        time_ms: started.elapsed().as_millis() as u32,
                        scheme: scheme.to_string(),
                        request_headers: raw_head,
                        response_headers: "HTTP/1.1 403 Forbidden".to_string(),
                        request_body: body_text,
                        response_body: String::new(),
                        note: format!("断点 #{}：已中断", rule.id),
                    });
                    return Ok(());
                }
                Some("mock") => {
                    let decision_value = decision.clone().unwrap();
                    let status = if decision_value.status == 0 { 200 } else { decision_value.status };
                    let payload = decision_value.body.clone().into_bytes();
                    let _ = client.write_all(
                        format!(
                            "HTTP/1.1 {status} OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            payload.len()
                        )
                        .as_bytes(),
                    );
                    let _ = client.write_all(&payload);
                    let _ = client.flush();
                    record(Entry {
                        id: 0,
                        method: method.clone(),
                        host: host.clone(),
                        path: path.clone(),
                        status,
                        size: payload.len() as u32,
                        time_ms: started.elapsed().as_millis() as u32,
                        scheme: scheme.to_string(),
                        request_headers: raw_head,
                        response_headers: format!("HTTP/1.1 {status} OK (breakpoint mock)"),
                        request_body: body_text,
                        response_body: String::from_utf8_lossy(&payload).to_string(),
                        note: format!("断点 #{}：已改写回包", rule.id),
                    });
                    return Ok(());
                }
                _ => {
                    // 放行：继续走转发，只留一条备注。
                    breakpoint_note = Some(if decision.is_some() {
                        format!("断点 #{}：已放行", rule.id)
                    } else {
                        format!("断点 #{}：超时自动放行", rule.id)
                    });
                }
            }
        }
        if rule.kind == "rewrite" && !rule.target.trim().is_empty() {
            let target = rule.target.trim();
            let without_scheme = target.strip_prefix("http://").or_else(|| target.strip_prefix("https://")).unwrap_or(target);
            let (next_host, next_path) = match without_scheme.split_once('/') {
                Some((host, rest)) => (host.to_string(), format!("/{rest}")),
                None => (without_scheme.to_string(), path.clone()),
            };
            let (next_host, next_port) = split_host_port(&next_host, if scheme == "https" { 443 } else { 80 });
            host = next_host;
            port = next_port;
            if target.contains('/') {
                path = next_path;
            }
        }
    }

    let upstream = match TcpStream::connect((host.as_str(), port)) {
        Ok(stream) => stream,
        Err(error) => {
            record(Entry {
                id: 0,
                method: method.clone(),
                host: host.clone(),
                path: path.clone(),
                status: 0,
                size: 0,
                time_ms: started.elapsed().as_millis() as u32,
                scheme: scheme.to_string(),
                request_headers: raw_head,
                response_headers: String::new(),
                request_body: String::new(),
                response_body: String::new(),
                note: format!("连接失败：{error}"),
            });
            return Ok(());
        }
    };
    let mut upstream = upstream;
    upstream.set_read_timeout(Some(Duration::from_secs(20))).ok();

    // 以 origin-form 转发，并强制短连接，读到 EOF 就是响应结束。
    let mut forwarded = format!("{method} {path} HTTP/1.1\r\n");
    for line in raw_head.lines().skip(1) {
        if line.trim().is_empty() {
            continue;
        }
        if let Some((key, _)) = line.split_once(':') {
            let key = key.trim();
            if key.eq_ignore_ascii_case("proxy-connection")
                || key.eq_ignore_ascii_case("connection")
                || key.eq_ignore_ascii_case("host")
            {
                continue;
            }
        }
        forwarded.push_str(line);
        forwarded.push_str("\r\n");
    }
    forwarded.push_str(&format!("Host: {host_header}\r\nConnection: close\r\n\r\n"));
    upstream.write_all(forwarded.as_bytes())?;
    if !body.is_empty() {
        upstream.write_all(&body)?;
    }
    upstream.flush().ok();

    let mut response: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match upstream.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => {
                response.extend_from_slice(&chunk[..read]);
                if response.len() > 8 * 1024 * 1024 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let split = find_subslice(&response, b"\r\n\r\n").unwrap_or(response.len());
    let response_head = String::from_utf8_lossy(&response[..split]).to_string();
    let response_body = if split + 4 <= response.len() {
        String::from_utf8_lossy(&response[split + 4..]).to_string()
    } else {
        String::new()
    };
    let status = response_head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u32>().ok())
        .unwrap_or(0);
    let elapsed = started.elapsed().as_millis() as u32;

    client.write_all(&response)?;
    client.flush().ok();

    let request_preview = String::from_utf8_lossy(&body).chars().take(4096).collect::<String>();
    let response_preview = response_body.chars().take(4096).collect::<String>();
    record(Entry {
        id: 0,
        method,
        host: host_header.clone(),
        path,
        status,
        size: response_body.len() as u32,
        time_ms: elapsed,
        scheme: scheme.to_string(),
        request_headers: raw_head,
        response_headers: response_head,
        request_body: request_preview,
        response_body: response_preview,
        note: breakpoint_note.clone().unwrap_or_default(),
    });
    Ok(())
}

/// 处理一条 HTTPS CONNECT：本地 TLS 终止后，按明文 HTTP 语义转发并记录。
///
/// 客户端以为在与真实站点通信，实际与这里的 rustls 服务端握手（叶证书由本地 CA 签发）；
/// 解密出的请求交给 reqwest 走真实 HTTPS 到上游。规则层（block/mock/breakpoint/rewrite）
/// 与明文路径共用同一套判定，命中次数也一并累计。
fn handle_mitm(
    mut client: TcpStream,
    host: &str,
    connect_head: &str,
    started: Instant,
) -> std::io::Result<()> {
    // 先告诉客户端隧道已建立，随后它就会在这个 socket 上发 TLS ClientHello。
    client.write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")?;
    client.flush().ok();

    let config = match tls::server_config(host) {
        Ok(config) => config,
        Err(error) => {
            record(Entry {
                id: 0,
                method: "CONNECT".to_string(),
                host: host.to_string(),
                path: String::new(),
                status: 0,
                size: 0,
                time_ms: started.elapsed().as_millis() as u32,
                scheme: "https".to_string(),
                request_headers: connect_head.to_string(),
                response_headers: String::new(),
                request_body: String::new(),
                response_body: String::new(),
                note: format!("HTTPS 解密准备失败：{error}"),
            });
            return Ok(());
        }
    };
    let conn = match ServerConnection::new(config) {
        Ok(conn) => conn,
        Err(error) => {
            record(Entry {
                id: 0,
                method: "CONNECT".to_string(),
                host: host.to_string(),
                path: String::new(),
                status: 0,
                size: 0,
                time_ms: started.elapsed().as_millis() as u32,
                scheme: "https".to_string(),
                request_headers: connect_head.to_string(),
                response_headers: String::new(),
                request_body: String::new(),
                response_body: String::new(),
                note: format!("TLS 握手初始化失败：{error}"),
            });
            return Ok(());
        }
    };
    let mut conn = conn;
    let mut tls = rustls::Stream::new(&mut conn, &mut client);

    // 一个 TLS 连接里浏览器可能复用多个请求；逐条读、逐条转发。
    loop {
        if STOP.load(Ordering::SeqCst) {
            break;
        }
        let (head, rest) = match read_headers(&mut tls) {
            Some(value) => value,
            None => break,
        };
        let (method, target, _version, raw_head) = match parse_request(&head) {
            Some(value) => value,
            None => break,
        };
        let path = target.clone();
        let content_length = header_value(&head, "content-length").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
        let mut body = rest;
        while body.len() < content_length {
            let mut chunk = [0u8; 8192];
            match tls.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => body.extend_from_slice(&chunk[..read]),
                Err(_) => break,
            }
        }

        let scheme = "https";
        let url = format!("{scheme}://{host}{path}");
        let delay_ms = state().delay_ms;
        if delay_ms > 0 {
            std::thread::sleep(Duration::from_millis(delay_ms.min(10_000) as u64));
        }
        let rule = {
            let guard = state();
            match_rule(&guard, &method, &url)
        };

        // 直接回包类规则：block / mock / 断点 abort|mock，都不需要访问上游。
        if let Some(ref rule) = rule {
            bump_hits(rule.id);
            if rule.kind == "block" {
                let payload: &[u8] = b"blocked by qingqi capture rule";
                write_http_response(&mut tls, 403, "Forbidden", "text/plain", payload);
                record(Entry {
                    id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                    status: 403, size: payload.len() as u32,
                    time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                    request_headers: raw_head, response_headers: "HTTP/1.1 403 Forbidden".to_string(),
                    request_body: String::new(), response_body: String::new(),
                    note: format!("命中规则 #{}：拦截（HTTPS 已解密）", rule.id),
                });
                break;
            }
            if rule.kind == "mock" {
                let status = if rule.status == 0 { 200 } else { rule.status };
                let payload = rule.body.clone().into_bytes();
                write_http_response(&mut tls, status, "OK", "application/json; charset=utf-8", &payload);
                record(Entry {
                    id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                    status, size: payload.len() as u32,
                    time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                    request_headers: raw_head, response_headers: format!("HTTP/1.1 {status} OK (mock)"),
                    request_body: String::new(),
                    response_body: String::from_utf8_lossy(&payload).chars().take(4096).collect(),
                    note: format!("命中规则 #{}：Mock 回包（HTTPS 已解密）", rule.id),
                });
                continue;
            }
            if rule.kind == "breakpoint" {
                let decision = wait_for_decision(&method, &url, host, &path, &raw_head, &body);
                match decision.as_ref().map(|item| item.action.as_str()) {
                    Some("abort") => {
                        let payload: &[u8] = b"aborted by qingqi breakpoint";
                        write_http_response(&mut tls, 403, "Forbidden", "text/plain", payload);
                        record(Entry {
                            id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                            status: 403, size: payload.len() as u32,
                            time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                            request_headers: raw_head, response_headers: "HTTP/1.1 403 Forbidden".to_string(),
                            request_body: String::from_utf8_lossy(&body).chars().take(4096).collect(),
                            response_body: String::new(), note: "断点：已中断（HTTPS 已解密）".to_string(),
                        });
                        break;
                    }
                    Some("mock") => {
                        let decision_value = decision.clone().unwrap();
                        let status = if decision_value.status == 0 { 200 } else { decision_value.status };
                        let payload = decision_value.body.clone().into_bytes();
                        write_http_response(&mut tls, status, "OK", "application/json; charset=utf-8", &payload);
                        record(Entry {
                            id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                            status, size: payload.len() as u32,
                            time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                            request_headers: raw_head, response_headers: format!("HTTP/1.1 {status} OK (breakpoint mock)"),
                            request_body: String::from_utf8_lossy(&body).chars().take(4096).collect(),
                            response_body: String::from_utf8_lossy(&payload).chars().take(4096).collect(),
                            note: "断点：已改写回包（HTTPS 已解密）".to_string(),
                        });
                        continue;
                    }
                    _ => { /* 放行 / 超时：继续走真实上游 */ }
                }
            }
        }

        // 转发到真实上游。rewrite 规则可改目标 URL。
        let mut target_url = url.clone();
        if let Some(ref rule) = rule {
            if rule.kind == "rewrite" && !rule.target.trim().is_empty() {
                let t = rule.target.trim();
                target_url = if t.starts_with("http://") || t.starts_with("https://") {
                    format!("{}{}", t.trim_end_matches('/'), path)
                } else {
                    format!("https://{}{}{}", t.trim_end_matches('/'), if path.starts_with('/') { "" } else { "/" }, path)
                };
            }
        }

        let client_http = match reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(20))
            .danger_accept_invalid_certs(false)
            .build()
        {
            Ok(client) => client,
            Err(error) => {
                record(Entry {
                    id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                    status: 0, size: 0, time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                    request_headers: raw_head, response_headers: String::new(), request_body: String::new(),
                    response_body: String::new(),
                    note: format!("HTTP 客户端初始化失败：{error}"),
                });
                break;
            }
        };
        let mut request = client_http.request(
            method.parse().unwrap_or(reqwest::Method::GET),
            &target_url,
        );
        // 透传原始请求头，去掉 hop-by-hop 与代理专用字段。
        for line in raw_head.lines().skip(1) {
            if let Some((key, value)) = line.split_once(':') {
                let key = key.trim();
                if matches!(
                    key.to_ascii_lowercase().as_str(),
                    "proxy-connection" | "connection" | "host" | "content-length" | "accept-encoding"
                ) {
                    continue;
                }
                request = request.header(key, value.trim());
            }
        }
        if !body.is_empty() {
            request = request.body(body.clone());
        }
        let response = match request.send() {
            Ok(response) => response,
            Err(error) => {
                record(Entry {
                    id: 0, method: method.clone(), host: host.to_string(), path: path.clone(),
                    status: 0, size: 0, time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
                    request_headers: raw_head, response_headers: String::new(),
                    request_body: String::from_utf8_lossy(&body).chars().take(4096).collect(),
                    response_body: String::new(), note: format!("上游请求失败：{error}"),
                });
                continue;
            }
        };

        let status = response.status().as_u16() as u32;
        let reason = response.status().canonical_reason().unwrap_or("OK").to_string();
        let response_headers = response
            .headers()
            .iter()
            .map(|(key, value)| format!("{}: {}", key, value.to_str().unwrap_or("")))
            .collect::<Vec<_>>()
            .join("\r\n");
        let response_bytes = response.bytes().unwrap_or_default();
        let response_preview = String::from_utf8_lossy(&response_bytes).chars().take(4096).collect::<String>();

        // 写回给客户端：用 chunked 之外的简单定长响应，强制短连接避免解析歧义。
        let mut wire = format!(
            "HTTP/1.1 {status} {reason}\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            response_bytes.len(),
            reason = reason
        )
        .into_bytes();
        wire.extend_from_slice(&response_bytes);
        if tls.write_all(&wire).is_err() {
            break;
        }
        let _ = tls.flush();

        record(Entry {
            id: 0, method, host: host.to_string(), path,
            status, size: response_bytes.len() as u32,
            time_ms: started.elapsed().as_millis() as u32, scheme: scheme.to_string(),
            request_headers: raw_head, response_headers,
            request_body: String::from_utf8_lossy(&body).chars().take(4096).collect(),
            response_body: response_preview,
            note: "HTTPS 已解密".to_string(),
        });
        // 已声明 Connection: close，写完后结束该 TLS 会话。
        break;
    }
    Ok(())
}

/// 写一个定长的明文 HTTP 响应到（已加密的）客户端流。
fn write_http_response<S: Write>(stream: &mut S, status: u32, reason: &str, content_type: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

/// 复用断点等待逻辑：挂起请求并轮询界面处置，返回决策（无决策返回 None）。
fn wait_for_decision(
    method: &str,
    url: &str,
    host: &str,
    path: &str,
    headers: &str,
    body: &[u8],
) -> Option<Decision> {
    let pending_id = {
        let mut guard = state();
        let id = guard.next_pending_id;
        guard.next_pending_id += 1;
        guard.pending.push(Pending {
            id,
            rule_id: 0,
            method: method.to_string(),
            url: url.to_string(),
            host: host.to_string(),
            path: path.to_string(),
            headers: headers.to_string(),
            body: String::from_utf8_lossy(body).chars().take(4096).collect(),
        });
        id
    };
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut decision = None;
    loop {
        if Instant::now() >= deadline || STOP.load(Ordering::SeqCst) {
            break;
        }
        let taken = {
            let mut guard = state();
            guard.decisions.iter().position(|(item, _)| *item == pending_id).map(|index| guard.decisions.remove(index).1)
        };
        if let Some(value) = taken {
            decision = Some(value);
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    state().pending.retain(|item| item.id != pending_id);
    decision
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_or_star_pattern_matches_anything() {
        assert!(pattern_matches("", "https://api.example.com/v1/orders"));
        assert!(pattern_matches("  *  ", "http://127.0.0.1:8899/x"));
    }

    #[test]
    fn plain_pattern_is_substring() {
        assert!(pattern_matches("example.com", "https://api.example.com/v1"));
        assert!(!pattern_matches("other.com", "https://api.example.com/v1"));
    }

    #[test]
    fn wildcard_pattern_respects_anchors() {
        assert!(pattern_matches("*/v1/orders*", "https://api.example.com/v1/orders/42"));
        assert!(pattern_matches("https://api.*/orders", "https://api.example.com/v1/orders"));
        assert!(!pattern_matches("https://api.*/orders", "https://api.example.com/v1/users"));
        assert!(!pattern_matches("/v1/*", "https://api.example.com/v2/orders"));
    }

    #[test]
    fn rule_lifecycle_and_hit_bump() {
        set_delay(0);
        let rule = add_rule("mock".to_string(), "/v1/orders".to_string(), "get".to_string(), 200, "{}".to_string(), String::new());
        assert_eq!(rule.method, "GET");
        assert!(rule.enabled);
        assert_eq!(rule.hits, 0);

        let guard = state();
        let hit = match_rule(&guard, "GET", "https://api.example.com/v1/orders");
        assert_eq!(hit.map(|r| r.id), Some(rule.id));
        assert_eq!(match_rule(&guard, "POST", "https://api.example.com/v1/orders").map(|r| r.id), None);
        drop(guard);

        bump_hits(rule.id);
        assert_eq!(rules().iter().find(|r| r.id == rule.id).map(|r| r.hits), Some(1));

        toggle_rule(rule.id, false);
        let guard = state();
        assert_eq!(match_rule(&guard, "GET", "https://api.example.com/v1/orders"), None);
        drop(guard);

        remove_rule(rule.id);
        assert!(rules().is_empty());
    }

    #[test]
    fn delay_setting_roundtrip() {
        set_delay(300);
        assert_eq!(delay(), 300);
        set_delay(0);
        assert_eq!(delay(), 0);
    }

    #[test]
    fn set_note_updates_existing_entry() {
        record(Entry {
            id: 0,
            method: "GET".to_string(),
            host: "example.test".to_string(),
            path: "/".to_string(),
            status: 200,
            size: 0,
            time_ms: 0,
            scheme: "http".to_string(),
            request_headers: String::new(),
            response_headers: String::new(),
            request_body: String::new(),
            response_body: String::new(),
            note: String::new(),
        });
        let id = list()[0].id;
        assert!(set_note(id, "待复现".to_string()));
        assert_eq!(list()[0].note, "待复现");
        assert!(!set_note(id + 9999, "x".to_string()));
        clear();
    }

    #[test]
    fn https_decrypt_toggle_roundtrip() {
        set_https_decrypt(false);
        assert!(!https_decrypt());
        set_https_decrypt(true);
        assert!(https_decrypt());
        assert!(status().https_decrypt);
        set_https_decrypt(false);
    }
}
