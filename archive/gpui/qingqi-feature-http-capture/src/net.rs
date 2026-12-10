//! 网络地址探测：为移动端接入（手机与电脑同一局域网）提供本机局域网 IPv4 地址。
//!
//! `sysinfo` 不暴露网卡 IP，这里使用「UDP 连接探测默认出口地址」的通用做法：
//! UDP `connect` 只做路由查找，不发送任何报文，因此不影响网络。
//! 结果按进程缓存，避免界面每次刷新都创建 socket。

use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    sync::OnceLock,
};

/// 探测目标：按顺序尝试，取第一个能确定出口地址的结果。
///
/// 使用多个公共 DNS 是为了在其中一个不可达（内网限制/VPN）时仍能拿到地址。
const PROBE_TARGETS: [([u8; 4], u16); 3] =
    [([8, 8, 8, 8], 80), ([1, 1, 1, 1], 80), ([223, 5, 5, 5], 80)];

/// 探测本机局域网 IPv4 地址，探测失败返回 `None`。
///
/// 结果在进程内缓存：抓包期间网卡地址变化（切换 Wi-Fi）需要重启应用才会刷新，
/// 这与「代理端口/证书目录同样在启动时确定」的行为一致。
pub fn detect_lan_ip() -> Option<String> {
    static CACHE: OnceLock<Option<String>> = OnceLock::new();
    CACHE.get_or_init(probe_lan_ip).clone()
}

fn probe_lan_ip() -> Option<String> {
    PROBE_TARGETS
        .iter()
        .find_map(|(octets, port)| probe_target(SocketAddr::from((*octets, *port))))
}

fn probe_target(target: SocketAddr) -> Option<String> {
    let socket = UdpSocket::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0))).ok()?;
    socket.connect(target).ok()?;

    match socket.local_addr().ok()?.ip() {
        // 回环 / 未指定地址对手机不可达，视为探测失败。
        IpAddr::V4(ip) if ip.is_loopback() || ip.is_unspecified() => None,
        IpAddr::V4(ip) => Some(ip.to_string()),
        IpAddr::V6(_) => None,
    }
}

/// 是否为可用的「手机可达」局域网地址。
pub fn is_lan_reachable(ip: Option<&str>) -> bool {
    let Some(ip) = ip else {
        return false;
    };
    match ip.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => !v4.is_loopback() && !v4.is_unspecified(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_is_not_lan_reachable() {
        assert!(!is_lan_reachable(Some("127.0.0.1")));
        assert!(!is_lan_reachable(Some("0.0.0.0")));
        assert!(!is_lan_reachable(None));
        assert!(is_lan_reachable(Some("192.168.1.10")));
    }
}
