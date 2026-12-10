//! 绑定层：http。只做 nsh `#[module]` 暴露与 DTO 转换，业务实现全在 `qingqi-core`。

use nsh_core::prelude::*;

/// 一次 http 能力调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HttpOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因；成功时为空串。
    pub error: String,
    /// 结果 JSON。
    pub data: String,
}

/// 把内核通用结果转成 nsh 可序列化的 HttpOutcome。
fn into_outcome(o: qingqi_core::Outcome) -> HttpOutcome {
    HttpOutcome { ok: o.ok, error: o.error, data: o.data }
}

/// 把 nsh 的进度回调适配成内核的 `ProgressSink`。
struct CallbackSink(Callback<String, ()>);

impl qingqi_core::http::ProgressSink for CallbackSink {
    fn emit(&self, data: String) {
        self.0.post(data);
    }
}

/// Http 能力（薄绑定，实现见 `qingqi-core::http`）。
#[module]
pub struct Http;

#[module]
impl Http {
    /// 见 `qingqi-core` 同名方法。
    pub async fn request(url: String, method: String, headers: String, body: String, timeout_ms: u64) -> HttpOutcome {
        into_outcome(qingqi_core::http::Http::request(url, method, headers, body, timeout_ms).await)
    }

    /// 见 `qingqi-core` 同名方法。
    pub async fn download_start(id: String, url: String, file: String, name: String, opts: String, #[args(task)] on_progress: Callback<String, ()>) -> HttpOutcome {
        let sink = CallbackSink(on_progress);
        into_outcome(qingqi_core::http::Http::download_start(id, url, file, name, opts, &sink).await)
    }

    /// 见 `qingqi-core` 同名方法。
    pub fn download_cancel(id: String) -> HttpOutcome {
        into_outcome(qingqi_core::http::Http::download_cancel(id))
    }

}
