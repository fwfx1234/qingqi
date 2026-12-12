//! 抓包代理的 HTTP 报文解析工具（无状态，可独立测试）。
//! 只负责字节流 → 请求行 / 头字段 / 主机端口的解析，不涉及抓包状态与规则。

use std::io::Read;
use std::net::TcpStream;
use std::time::Duration;

/// 从 TCP 流读取到 `\r\n\r\n` 分隔的头部，返回（头文本, 剩余字节）。
/// 15 秒读超时、头部上限 64 KB；空流返回 None。
pub(crate) fn read_headers(stream: &mut TcpStream) -> Option<(String, Vec<u8>)> {
    stream.set_read_timeout(Some(Duration::from_secs(15))).ok();
    let mut buffer: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let read = stream.read(&mut chunk).ok()?;
        if read == 0 {
            break;
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(index) = find_subslice(&buffer, b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&buffer[..index]).to_string();
            let rest = buffer[index + 4..].to_vec();
            return Some((head, rest));
        }
        if buffer.len() > 64 * 1024 {
            break;
        }
    }
    if buffer.is_empty() { None } else { Some((String::from_utf8_lossy(&buffer).to_string(), Vec::new())) }
}

/// 在字节流中查找子串首次出现的位置。
pub(crate) fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

/// 从头文本中按名字取字段值（跳过首行状态行，大小写不敏感）。
pub(crate) fn header_value(headers: &str, name: &str) -> Option<String> {
    for line in headers.lines().skip(1) {
        if let Some((key, value)) = line.split_once(':') {
            if key.trim().eq_ignore_ascii_case(name) {
                return Some(value.trim().to_string());
            }
        }
    }
    None
}

/// 解析请求行，返回（方法, 目标, 版本, 原始头文本）。
pub(crate) fn parse_request(head: &str) -> Option<(String, String, String, String)> {
    let mut lines = head.lines();
    let first = lines.next()?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let version = parts.next().unwrap_or("HTTP/1.1").to_string();
    Some((method, target, version, head.to_string()))
}

/// 把 `host[:port]` 拆成（主机, 端口）；无端口时用默认值。
pub(crate) fn split_host_port(host: &str, default_port: u16) -> (String, u16) {
    if let Ok(socket) = host.parse::<std::net::SocketAddr>() {
        return (socket.ip().to_string(), socket.port());
    }
    match host.rsplit_once(':') {
        Some((name, port)) if port.chars().all(|c| c.is_ascii_digit()) => {
            (name.to_string(), port.parse().unwrap_or(default_port))
        }
        _ => (host.to_string(), default_port),
    }
}
