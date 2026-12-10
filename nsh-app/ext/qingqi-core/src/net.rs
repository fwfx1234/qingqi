//! 网络速率采样：给托盘与快速启动提供真实的收发速率。
//! 使用 sysinfo 的累计计数，两次采样之间求差得到速率。

use std::sync::Mutex;
use std::time::Instant;
use sysinfo::Networks;

#[derive(Debug, Clone, PartialEq)]
pub struct NetSample {
    pub rx_per_sec: u64,
    pub tx_per_sec: u64,
    pub total_rx: u64,
    pub total_tx: u64,
    pub interfaces: u32,
}

static LAST: Mutex<Option<(Instant, u64, u64)>> = Mutex::new(None);

/// 采样一次。第一次调用速率为 0，之后按与上次调用的时间差计算。
pub fn sample() -> NetSample {
    let networks = Networks::new_with_refreshed_list();
    let mut rx = 0u64;
    let mut tx = 0u64;
    let mut interfaces = 0u32;
    for (_name, data) in &networks {
        interfaces += 1;
        rx = rx.saturating_add(data.total_received());
        tx = tx.saturating_add(data.total_transmitted());
    }

    let now = Instant::now();
    let mut last = match LAST.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    let (rx_per_sec, tx_per_sec) = match *last {
        Some((then, prev_rx, prev_tx)) => {
            let seconds = now.duration_since(then).as_secs_f64().max(0.001);
            (
                ((rx.saturating_sub(prev_rx)) as f64 / seconds) as u64,
                ((tx.saturating_sub(prev_tx)) as f64 / seconds) as u64,
            )
        }
        None => (0, 0),
    };
    *last = Some((now, rx, tx));
    NetSample { rx_per_sec, tx_per_sec, total_rx: rx, total_tx: tx, interfaces }
}
