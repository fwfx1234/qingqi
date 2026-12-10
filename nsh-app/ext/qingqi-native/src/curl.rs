//! 绑定层：curl。只做 nsh `#[module]` 暴露与 DTO 转换，业务实现全在 `qingqi-core`。

use nsh_core::prelude::*;

/// 一次 curl 能力调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct CurlOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因；成功时为空串。
    pub error: String,
    /// 结果 JSON。
    pub data: String,
}

/// 把内核通用结果转成 nsh 可序列化的 CurlOutcome。
fn into_outcome(o: qingqi_core::Outcome) -> CurlOutcome {
    CurlOutcome { ok: o.ok, error: o.error, data: o.data }
}

/// Curl 能力（薄绑定，实现见 `qingqi-core::curl`）。
#[module]
pub struct Curl;

#[module]
impl Curl {
    /// 见 `qingqi-core` 同名方法。
    pub fn parse(command: String) -> CurlOutcome {
        into_outcome(qingqi_core::curl::Curl::parse(command))
    }

}
