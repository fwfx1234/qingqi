use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use sysinfo::Networks;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NetworkInterfaceSnapshot {
    pub name: String,
    pub received_per_sec: u64,
    pub transmitted_per_sec: u64,
    pub total_received: u64,
    pub total_transmitted: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct NetworkSnapshot {
    pub ready: bool,
    pub received_per_sec: u64,
    pub transmitted_per_sec: u64,
    pub total_received: u64,
    pub total_transmitted: u64,
    pub interfaces: Vec<NetworkInterfaceSnapshot>,
}

pub struct NetworkSampler {
    networks: Networks,
    last_sampled_at: Option<Instant>,
    last_totals: HashMap<String, (u64, u64)>,
}

pub fn rate_per_sec(delta_bytes: u64, elapsed: Duration) -> u64 {
    if elapsed < Duration::from_millis(250) {
        return 0;
    }
    (delta_bytes as f64 / elapsed.as_secs_f64().max(0.001)).round() as u64
}

pub fn sample_rates_from_deltas(
    received_delta: u64,
    transmitted_delta: u64,
    elapsed: Duration,
) -> (u64, u64) {
    (
        rate_per_sec(received_delta, elapsed),
        rate_per_sec(transmitted_delta, elapsed),
    )
}

impl NetworkSampler {
    pub fn new() -> Self {
        Self {
            networks: Networks::new_with_refreshed_list(),
            last_sampled_at: None,
            last_totals: HashMap::new(),
        }
    }

    pub fn sample(&mut self) -> NetworkSnapshot {
        let now = Instant::now();
        let elapsed = self
            .last_sampled_at
            .map(|last| now.saturating_duration_since(last))
            .unwrap_or_default();
        self.networks.refresh();
        self.last_sampled_at = Some(now);

        let ready = elapsed >= Duration::from_millis(250);
        let mut snapshot = NetworkSnapshot {
            ready,
            ..NetworkSnapshot::default()
        };

        for (name, data) in &self.networks {
            let total_received = data.total_received();
            let total_transmitted = data.total_transmitted();
            let (last_received, last_transmitted) = self
                .last_totals
                .get(name.as_str())
                .copied()
                .unwrap_or((total_received, total_transmitted));
            let received_delta = total_received.saturating_sub(last_received);
            let transmitted_delta = total_transmitted.saturating_sub(last_transmitted);
            let (received, transmitted) =
                sample_rates_from_deltas(received_delta, transmitted_delta, elapsed);
            self.last_totals
                .insert(name.clone(), (total_received, total_transmitted));

            snapshot.received_per_sec = snapshot.received_per_sec.saturating_add(received);
            snapshot.transmitted_per_sec = snapshot.transmitted_per_sec.saturating_add(transmitted);
            snapshot.total_received = snapshot.total_received.saturating_add(total_received);
            snapshot.total_transmitted =
                snapshot.total_transmitted.saturating_add(total_transmitted);

            if received > 0 || transmitted > 0 || total_received > 0 || total_transmitted > 0 {
                snapshot.interfaces.push(NetworkInterfaceSnapshot {
                    name: name.clone(),
                    received_per_sec: received,
                    transmitted_per_sec: transmitted,
                    total_received,
                    total_transmitted,
                });
            }
        }

        snapshot.interfaces.sort_by(|a, b| {
            let a_total = a.received_per_sec.saturating_add(a.transmitted_per_sec);
            let b_total = b.received_per_sec.saturating_add(b.transmitted_per_sec);
            b_total.cmp(&a_total).then_with(|| a.name.cmp(&b.name))
        });

        snapshot
    }
}

impl Default for NetworkSampler {
    fn default() -> Self {
        Self::new()
    }
}

/// 网速展示单位，最小 KB（不再出现 B/s）。
const RATE_UNITS: [&str; 4] = ["K", "M", "G", "T"];
/// 单位进位基数：1M = 1024K。
const RATE_UNIT_STEP: f64 = 1024.0;
/// 数值上限：不超过 4 位数，达到 1000 就进位到上一级单位。
const RATE_MAX_VALUE: f64 = 1000.0;

/// 把字节/秒换算成展示文本，例如 `1.24M/s`。
pub fn format_rate(bytes_per_sec: u64) -> String {
    let (value, unit) = scale_rate(bytes_per_sec);
    format!("{value}{unit}/s")
}

/// 把字节/秒拆成「数值 + 单位」两部分。
///
/// 规则（网速统计）：
/// - 最小单位 KB，低速也不再退回 B/s；
/// - 数值最多 4 位数，达到 1000 自动进位到上一级单位（1000K → 约 1.0M）；
/// - 数值越小保留的小数位越多，保证慢速时也看得清，且总位数不超标。
pub fn scale_rate(bytes_per_sec: u64) -> (String, &'static str) {
    if bytes_per_sec == 0 {
        return (String::from("0"), RATE_UNITS[0]);
    }

    let mut value = bytes_per_sec as f64 / RATE_UNIT_STEP;
    let mut unit = 0;
    loop {
        let decimals = rate_decimals(value);
        let rounded = round_to(value, decimals);
        if rounded >= RATE_MAX_VALUE && unit + 1 < RATE_UNITS.len() {
            value /= RATE_UNIT_STEP;
            unit += 1;
            continue;
        }
        // 四舍五入后归零（每秒只有几个字节）时收成 "0"，避免出现 "0.00K"。
        if rounded <= 0.0 {
            return (String::from("0"), RATE_UNITS[unit]);
        }
        return (format!("{:.*}", decimals, rounded), RATE_UNITS[unit]);
    }
}

/// 小数位：<10 保留 2 位、<100 保留 1 位、其余整数，数值部分始终不超过 3 位数字。
fn rate_decimals(value: f64) -> usize {
    if value < 10.0 {
        2
    } else if value < 100.0 {
        1
    } else {
        0
    }
}

fn round_to(value: f64, decimals: usize) -> f64 {
    let factor = 10u32.pow(decimals as u32) as f64;
    (value * factor).round() / factor
}

pub fn format_bytes(bytes: u64, suffix: &str) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = KB * 1024.0;
    const GB: f64 = MB * 1024.0;

    let bytes = bytes as f64;
    if bytes >= GB {
        format!("{:.1}G{}", bytes / GB, suffix)
    } else if bytes >= MB {
        format!("{:.1}M{}", bytes / MB, suffix)
    } else if bytes >= KB {
        format!("{:.1}K{}", bytes / KB, suffix)
    } else {
        format!("{bytes:.0}B{suffix}")
    }
}

#[cfg(test)]
mod tests {
    use super::{format_bytes, format_rate, rate_per_sec, sample_rates_from_deltas, scale_rate};
    use std::time::Duration;

    #[test]
    fn formats_network_rates() {
        assert_eq!(format_rate(0), "0K/s");
        assert_eq!(format_rate(512), "0.50K/s");
        assert_eq!(format_rate(1536), "1.50K/s");
        assert_eq!(format_rate(2 * 1024 * 1024), "2.00M/s");
    }

    #[test]
    fn promotes_rate_unit_before_it_grows_past_four_digits() {
        // 999K 仍是 3 位数字，停在本级。
        assert_eq!(format_rate(999 * 1024), "999K/s");
        // 1000K 进位到 M（1024 进制，1000K 约等于 0.98M）并保留小数。
        assert_eq!(format_rate(1000 * 1024), "0.98M/s");
        assert_eq!(format_rate(1024 * 1024), "1.00M/s");
        assert_eq!(format_rate(1000 * 1024 * 1024), "0.98G/s");
        // 上一级单位里数值同样不超过 4 位。
        assert_eq!(format_rate(999 * 1024 * 1024), "999M/s");
        assert_eq!(format_rate(999 * 1024 * 1024 * 1024), "999G/s");
        assert_eq!(format_rate(1000 * 1024 * 1024 * 1024), "0.98T/s");
    }

    #[test]
    fn keeps_slow_rates_readable_in_kilobytes() {
        // 低速也不退回 B/s，且小数位随量级增加而减少。
        assert_eq!(format_rate(10), "0.01K/s");
        assert_eq!(format_rate(1024 * 9 + 512), "9.50K/s");
        assert_eq!(format_rate(1024 * 12), "12.0K/s");
        assert_eq!(format_rate(1024 * 512), "512K/s");
    }

    #[test]
    fn rate_text_never_exceeds_four_digits() {
        for bytes_per_sec in [
            0,
            1,
            999,
            1_023,
            10_240,
            102_400,
            999_424,
            1_024_000,
            1_048_576,
            999 * 1024 * 1024,
            1_024 * 1024 * 1024,
            10 * 1024 * 1024 * 1024,
        ] {
            let (value, _) = scale_rate(bytes_per_sec);
            let digits = value.chars().filter(char::is_ascii_digit).count();
            assert!(
                digits <= 4,
                "{bytes_per_sec}B/s formatted as {value} with {digits} digits"
            );
        }
    }

    #[test]
    fn formats_totals_with_custom_suffix() {
        assert_eq!(format_bytes(1024, ""), "1.0K");
        assert_eq!(format_bytes(1024 * 1024 * 1024, ""), "1.0G");
    }

    #[test]
    fn computes_rates_from_delta_and_elapsed_time() {
        assert_eq!(rate_per_sec(1024, Duration::from_secs(1)), 1024);
        assert_eq!(rate_per_sec(1024, Duration::from_millis(500)), 2048);
        assert_eq!(rate_per_sec(1024, Duration::from_millis(100)), 0);
    }

    #[test]
    fn computes_download_and_upload_from_sysinfo_deltas() {
        // sysinfo::NetworkData::received/transmitted are already deltas since
        // the previous refresh, so the sampler must only divide by elapsed time.
        assert_eq!(
            sample_rates_from_deltas(2048, 1024, Duration::from_secs(2)),
            (1024, 512)
        );
    }
}
