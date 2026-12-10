//! 绑定层：host。只做 nsh `#[module]` 暴露与 DTO 转换，业务实现全在 `qingqi-core`。

use nsh_core::prelude::*;

/// 一次 host 能力调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HostOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因；成功时为空串。
    pub error: String,
    /// 结果 JSON。
    pub data: String,
}

/// 把内核通用结果转成 nsh 可序列化的 HostOutcome。
fn into_outcome(o: qingqi_core::Outcome) -> HostOutcome {
    HostOutcome { ok: o.ok, error: o.error, data: o.data }
}

/// Host 能力（薄绑定，实现见 `qingqi-core::host`）。
#[module]
pub struct Host;

#[module]
impl Host {
    /// 见 `qingqi-core` 同名方法。
    pub fn info(version: String, api_version: String, nsh_version: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::info(version, api_version, nsh_version))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn reveal(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::reveal(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn open(target: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::open(target))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn remove_tree(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::remove_tree(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn stat(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::stat(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn list(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::list(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn run(cmd: String, args: String, cwd: String, timeout_ms: u32, env: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::run(cmd, args, cwd, timeout_ms, env))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn which(cmd: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::which(cmd))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn base64_encode(text: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::base64_encode(text))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn base64_decode(text: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::base64_decode(text))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn timestamp_parse(value: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::timestamp_parse(value))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn read_text(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::read_text(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn read_bytes(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::read_bytes(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn write_text(path: String, data: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::write_text(path, data))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn write_bytes(path: String, data: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::write_bytes(path, data))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn append_text(path: String, data: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::append_text(path, data))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn exists(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::exists(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn mkdir(path: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::mkdir(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn copy(from: String, to: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::copy(from, to))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn move_path(from: String, to: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::move_path(from, to))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn store_get(dir: String, owner: String, key: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::store_get(dir, owner, key))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn store_set(dir: String, owner: String, key: String, value: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::store_set(dir, owner, key, value))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn store_remove(dir: String, owner: String, key: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::store_remove(dir, owner, key))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn store_keys(dir: String, owner: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::store_keys(dir, owner))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn store_clear(dir: String, owner: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::store_clear(dir, owner))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn secrets_get(dir: String, owner: String, key: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::secrets_get(dir, owner, key))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn secrets_set(dir: String, owner: String, key: String, value: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::secrets_set(dir, owner, key, value))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn secrets_remove(dir: String, owner: String, key: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::secrets_remove(dir, owner, key))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn secrets_list(dir: String, owner: String) -> HostOutcome {
        into_outcome(qingqi_core::host::Host::secrets_list(dir, owner))
    }

}
