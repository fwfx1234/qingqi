//! 青柒能力内核（`qingqi-core`）。
//!
//! # 分层契约
//!
//! 本 crate 是**唯一**承载业务实现的一层，硬约束：
//!
//! - **零 UI 框架依赖**：不引用 `nsh-core` / `nsh-base` / GPUI / 任何窗口或信号类型。
//!   换 UI 层（TSX+nsh、Tauri、原生 SwiftUI……）时本 crate 原样复用，只需重写绑定层。
//! - **对外只暴露 Rust API 与 `serde` DTO**：不出现 `JsObject`、`#[module]`、`Callback`
//!   这类宿主专属类型；跨边界数据一律用可序列化结构体或 JSON 字符串。
//! - **状态机归本层**：下载队列、抓包规则、软件索引、插件生命周期计时等策略都留在这里，
//!   绑定层与 UI 层只负责转发与渲染，不许自己拼策略。
//!
//! `qingqi-native` 是唯一依赖 nsh 的薄绑定 crate：把这里的函数一一映射成
//! `#[module]` 方法，并负责 `Outcome` → `XxxOutcome` 的类型转换。
//!
//! # 稳定性
//!
//! 这里的公共结构体字段与方法签名即 SDK 契约，变更需按 semver 评估；
//! 上层 `src/sdk/types.ts` 的中文 JSDoc 契约与之一一对应。

pub mod apps;
pub mod capture;
pub mod curl;
pub mod db;
pub mod display;
pub mod host;
pub mod http;
pub mod image;
pub mod json;
pub mod net;
pub mod plugins;
pub mod qr;

/// 跨边界通用结果。
///
/// 所有能力函数统一用它表达成功 / 失败，避免每个模块各自定义一套 DTO。
/// `data` 恒为 JSON 字符串，由绑定层直接透出给 TS SDK，再由 SDK 反序列化成强类型。
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Outcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因（中文，面向用户）；成功时为空串。
    pub error: String,
    /// 结果 JSON；失败时为空串。
    pub data: String,
}

impl Outcome {
    /// 构造成功结果。
    /// @param data 结果 JSON 字符串，可为空串表示无返回值。
    pub fn ok(data: impl Into<String>) -> Self {
        Self { ok: true, error: String::new(), data: data.into() }
    }

    /// 构造失败结果。
    /// @param error 中文失败原因。
    pub fn fail(error: impl Into<String>) -> Self {
        Self { ok: false, error: error.into(), data: String::new() }
    }
}
