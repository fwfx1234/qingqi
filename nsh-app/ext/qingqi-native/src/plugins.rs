//! 绑定层：plugins。只做 nsh `#[module]` 暴露与 DTO 转换，业务实现全在 `qingqi-core`。

use nsh_core::prelude::*;

/// 一次 plugins 能力调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct PluginsOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因；成功时为空串。
    pub error: String,
    /// 结果 JSON。
    pub data: String,
}

/// 把内核通用结果转成 nsh 可序列化的 PluginsOutcome。
fn into_outcome(o: qingqi_core::Outcome) -> PluginsOutcome {
    PluginsOutcome { ok: o.ok, error: o.error, data: o.data }
}

/// Plugins 能力（薄绑定，实现见 `qingqi-core::plugins`）。
#[module]
pub struct Plugins;

#[module]
impl Plugins {
    /// 见 `qingqi-core` 同名方法。
    pub fn serve(root: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::serve(root))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn install(package: String, root: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::install(package, root))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn remove(root: String, id: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::remove(root, id))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn list(root: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::list(root))
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn sha256(path: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::sha256(path))
    }

    /// 见 `qingqi-core` 同名方法。
    pub async fn download(url: String, target: String, sha256: String) -> PluginsOutcome {
        into_outcome(qingqi_core::plugins::Plugins::download(url, target, sha256).await)
    }

}
