//! QingQi 应用的 Rust 侧：一个 nshm，暴露可被 TSX 调用的业务能力。
//! 业务逻辑从旧版工程平移（纯 Rust，无 UI 框架依赖），UI 全部交给 TSX。

use nsh_core::prelude::*;

// 纯 Rust 能力实现已下沉到 qingqi-core（无 nsh 依赖，可复用 / 可换 UI 层）。
// 本 crate 只保留 nsh 绑定壳：JsObject DTO 与 #[module] 转发方法。
use qingqi_core::{apps, capture, db, display, image, json, net, qr};

mod curl;
mod dock;
mod host;
mod http;
mod menubar;
mod package_plugins;
#[cfg(target_os = "macos")]
mod package_view;

#[native_components(macos)]
fn package_components(components: &nsh_platform_macos::Components) {
    package_view::register(components);
}

pub use host::Host;
pub use http::Http;
pub use package_plugins::PackagePlugins;
pub use curl::Curl;

/// 本 crate 导出给 TSX 的能力（`import { Json, Qr, Image, Net, Capture, Host, PackagePlugins } from "qingqi-native"`）。
#[native_module("qingqi-native")]
fn native(registry: &mut Registry) {
    registry.module::<Json>();
    registry.module::<Apps>();
    registry.module::<Qr>();
    registry.module::<Image>();
    registry.module::<Net>();
    registry.module::<Capture>();
    registry.module::<Db>();
    registry.module::<Display>();
    registry.module::<Host>();
    registry.module::<Http>();
    registry.module::<PackagePlugins>();
    registry.module::<Curl>();
    registry.module::<MenuBar>();
    registry.module::<Dock>();
}

/// macOS Dock 图标显示开关（业务实现在 `dock` 模块）。
#[module]
pub struct Dock;

#[module]
impl Dock {
    /// 显示或隐藏 macOS Dock 图标；关闭后仍可从菜单栏图标 / 全局热键唤起应用。
    /// @param visible true 显示，false 隐藏。
    pub fn set_icon_visible(visible: bool) {
        dock::set_icon_visible(visible);
    }

    /// 主动激活应用：隐藏 Dock 图标后从热键 / 菜单栏唤起窗口用。
    pub fn activate() {
        dock::activate();
    }

    /// 给声明为「所有 Space」的全局入口窗口（启动器、`window.overFullscreen: true`
    /// 的插件窗口）补上「加入其他 App 全屏 Space」的集合行为（macOS 13+ 的
    /// `CanJoinAllApplications`）。普通插件窗口（`workspaces="current"`）会被跳过。
    /// 窗口创建后调用；后续新开的入口窗口也要再补。
    pub fn enable_fullscreen_join() {
        dock::enable_fullscreen_join();
    }
}

/// 菜单栏网速项：与 nsh 的托盘图标分开的第二个状态栏项，显示两行速率。
#[module]
pub struct MenuBar;

#[module]
impl MenuBar {
    /// 更新两行文字（`top` 下行、`bottom` 上行）；`visible` 为假时移除该项。
    pub fn set(top: String, bottom: String, visible: bool) {
        menubar::set(top, bottom, visible);
    }

    /// 取走一次点击（没有点击返回 false）。JS 侧轮询调用。
    pub fn take_click() -> bool {
        menubar::take_click()
    }

    /// 该项在屏幕上的位置 JSON `{x,y,width,height}`；不可用时为空串。
    pub fn bounds() -> String {
        menubar::bounds()
    }
}

/// 一次应用索引调用的结果：`ok` 为假时看 `error`，否则 `data` 是应用数组的 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AppsOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因，成功时为空。
    pub error: String,
    /// 结果 JSON：已安装应用数组。
    pub data: String,
}

/// 一次后台扫描轮询结果：`data` 是当前应用列表 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct AppsPollResult {
    /// 是否已完成元数据与图标两阶段。
    pub done: bool,
    /// 结果版本号；变化即表示列表已更新。
    pub revision: u32,
    /// 失败原因，成功时为空。
    pub error: String,
    /// 当前应用列表 JSON。
    pub data: String,
}

/// 已安装应用索引：元数据扫描、图标缓存与应用启动。
#[module]
pub struct Apps;

#[module]
impl Apps {
    /// 只读本地缓存（不扫描），用于冷启动秒开；破损图标路径会被顺手清掉。
    pub fn cached(cache_dir: String) -> AppsOutcome {
        let apps = apps::cached(&cache_dir);
        let rows: Vec<serde_json::Value> = apps.iter().map(apps::InstalledApp::to_json).collect();
        AppsOutcome {
            ok: true,
            error: String::new(),
            data: serde_json::to_string(&rows).unwrap_or_else(|_| "[]".to_string()),
        }
    }

    /// 在后台线程刷新索引：先探查路径，未变化直接复用缓存；`force` 跳过探查强制重扫。
    pub fn start_scan(cache_dir: String, force: bool) -> AppsOutcome {
        match apps::start_scan(cache_dir, force) {
            Ok(()) => AppsOutcome { ok: true, error: String::new(), data: String::new() },
            Err(error) => AppsOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 轮询后台扫描进度；`done` 后停止轮询。
    pub fn poll_scan() -> AppsPollResult {
        match apps::poll_scan() {
            Ok(snapshot) => {
                let rows: Vec<serde_json::Value> = snapshot.apps.iter().map(apps::InstalledApp::to_json).collect();
                AppsPollResult {
                    done: snapshot.done,
                    revision: snapshot.revision,
                    error: snapshot.error.unwrap_or_default(),
                    data: serde_json::to_string(&rows).unwrap_or_else(|_| "[]".to_string()),
                }
            }
            Err(error) => AppsPollResult { done: true, revision: 0, error, data: "[]".to_string() },
        }
    }

    /// 用系统默认方式打开一个应用。
    pub fn open(path: String) -> AppsOutcome {
        match apps::open(&path) {
            Ok(()) => AppsOutcome { ok: true, error: String::new(), data: String::new() },
            Err(error) => AppsOutcome { ok: false, error, data: String::new() },
        }
    }
}

/// 一次显示器调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DisplayOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因，成功时为空。
    pub error: String,
    /// 结果 JSON。
    pub data: String,
}

/// 显示器与显示模式：CoreGraphics 的真实模式表与真实切换。
#[module]
pub struct Display;

#[module]
impl Display {
    /// 当前在线显示器，字段见 `display::descriptors_json`。
    pub fn list() -> String {
        display::descriptors_json().to_string()
    }

    /// 一台显示器的全部模式；`index` 原样交给 `set_mode`。
    pub fn modes(id: u32) -> String {
        display::modes_json(id).to_string()
    }

    /// 按 `modes()` 给出的下标切换模式。
    pub fn set_mode(id: u32, index: u32) -> DisplayOutcome {
        match display::set_mode(id, index as usize) {
            Ok(()) => DisplayOutcome { ok: true, error: String::new(), data: String::new() },
            Err(error) => DisplayOutcome { ok: false, error, data: String::new() },
        }
    }
}

/// 插件数据库：每个插件一个 SQLite 文件，SQL 由宿主 API 层约束。
#[module]
pub struct Db;

/// 一次数据库调用的结果：`ok` 为假时看 `error`，否则 `data` 是 JSON。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DbOutcome {
    /// 是否成功。
    pub ok: bool,
    /// 失败原因，成功时为空。
    pub error: String,
    /// 结果 JSON：写操作是 `{changes, lastInsertId}`，查询是行数组。
    pub data: String,
}

#[module]
impl Db {
    /// 执行一条写语句；`params` 是 JSON 数组。
    pub fn exec(path: String, sql: String, params: String) -> DbOutcome {
        match db::exec(&path, &sql, &params) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 在一个事务里执行多条语句；`ops` 是 `[{sql, params}]` 的 JSON。
    pub fn batch(path: String, ops: String) -> DbOutcome {
        match db::batch(&path, &ops) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 查询，返回行对象数组；`params` 是 JSON 数组。
    pub fn query(path: String, sql: String, params: String) -> DbOutcome {
        match db::query(&path, &sql, &params) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 版本化迁移：目标版本更大时才执行 sql，重复调用安全。
    pub fn migrate(path: String, table: String, version: u64, sql: String) -> DbOutcome {
        match db::migrate(&path, &table, version, &sql) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 集合操作：op 为 insert/insertMany/find/update/remove/count/clear/ensure，payload 为 JSON 参数。
    pub fn collection(path: String, table: String, op: String, payload: String) -> DbOutcome {
        match db::collection_op(&path, &table, &op, &payload) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }

    /// 剪贴板历史操作：op 为 ensure/query/count/get/add/pin/remove/clear，payload 为 JSON 参数。
    pub fn clipboard(path: String, table: String, op: String, payload: String, max_records: u64) -> DbOutcome {
        match db::clipboard_op(&path, &table, &op, &payload, max_records) {
            Ok(data) => DbOutcome { ok: true, error: String::new(), data },
            Err(error) => DbOutcome { ok: false, error, data: String::new() },
        }
    }
}

/// JSON 处理模式：格式化 / 压缩 / 校验 / 查询。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum JsonMode {
    /// 缩进格式化。
    Format,
    /// 压缩为单行。
    Compact,
    /// 仅校验是否合法。
    Validate,
    /// 按键路径查询，如 `a.b[0]`。
    Query,
}

/// JSON 处理的统计信息。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct JsonStats {
    /// 字符数。
    pub char_count: u32,
    /// 行数。
    pub line_count: u32,
    /// 顶层值的类型。
    pub kind: String,
    /// 序列化后的字节数。
    pub size: u32,
    /// 最大嵌套深度。
    pub depth: u32,
}

/// 解析错误的位置信息。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct JsonError {
    /// 错误描述。
    pub message: String,
    /// 出错行。
    pub line: u32,
    /// 出错列。
    pub column: u32,
    /// 出错阶段。
    pub phase: String,
}

/// 一次 JSON 处理的结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct JsonResult {
    /// 输出文本；出错时为空。
    pub output: String,
    /// 命中项数：数组结果为元素个数，单值为 1。
    pub matches: u32,
    /// 面向用户的状态文案。
    pub status: String,
    /// 解析错误，成功时为 null。
    pub error: Option<JsonError>,
    /// 统计信息，失败时为 null。
    pub stats: Option<JsonStats>,
}

/// JSON 工具：格式化、压缩、校验与查询。
#[module]
pub struct Json;

#[module]
impl Json {
    /// 处理一段 JSON。`mode` 为 `"format" | "compact" | "validate" | "query"`。
    pub fn process(input: String, query: String, mode: JsonMode) -> JsonResult {
        let internal_mode = match mode {
            JsonMode::Format => json::JsonMode::Format,
            JsonMode::Compact => json::JsonMode::Compact,
            JsonMode::Validate => json::JsonMode::Validate,
            JsonMode::Query => json::JsonMode::Query,
        };
        let result = json::run(&input, &query, internal_mode);
        JsonResult {
            output: result.output,
            matches: result.matches as u32,
            status: result.status,
            error: result.error.map(|e| JsonError {
                message: e.message,
                line: e.line as u32,
                column: e.column as u32,
                phase: e.phase.to_string(),
            }),
            stats: result.stats.map(|s| JsonStats {
                char_count: s.char_count as u32,
                line_count: s.line_count as u32,
                kind: s.kind,
                size: s.size as u32,
                depth: s.depth as u32,
            }),
        }
    }
}

/// 二维码生成结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct QrResult {
    /// 矩阵边长（模块数）。
    pub size: u32,
    /// 逐行的 0/1 字符串，`1` 为深色模块。
    pub rows: Vec<String>,
    /// 出错信息，成功时为 null。
    pub error: Option<String>,
}

/// 二维码工具：把文本编码成矩阵，交给 TSX 绘制，也能导出 PNG 或识别图片。
#[module]
pub struct Qr;

/// 二维码 PNG 结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct QrPngResult {
    /// PNG 的 base64。
    pub data: String,
    /// 图片边长（像素）。
    pub size: u32,
    /// 出错信息，成功时为 null。
    pub error: Option<String>,
}

/// 二维码识别结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct QrDecodedResult {
    /// 识别出的文本；失败时为空。
    pub text: String,
    /// 出错信息，成功时为 null。
    pub error: Option<String>,
}

#[module]
impl Qr {
    /// 生成二维码。`ec` 为纠错级别 "L" | "M" | "Q" | "H"，返回矩阵行与出错信息。
    pub fn generate(text: String, ec: String) -> QrResult {
        match qr::generate(&text, &ec) {
            Ok(matrix) => QrResult { size: matrix.size as u32, rows: matrix.rows, error: None },
            Err(error) => QrResult { size: 0, rows: Vec::new(), error: Some(error) },
        }
    }

    /// 生成二维码 PNG。`target` 为图片边长像素，`border` 为静区模块数。
    pub fn png(text: String, ec: String, target: u32, border: u32) -> QrPngResult {
        let result = qr::png(&text, &ec, target, border);
        QrPngResult { data: result.data, size: result.size, error: result.error }
    }

    /// 从图片（base64）识别二维码。
    pub fn decode(data: String) -> QrDecodedResult {
        let result = qr::decode(&data);
        QrDecodedResult { text: result.text, error: result.error }
    }

    /// 从本地图片文件识别二维码，读文件与解码都在 Rust 侧完成。
    pub fn decode_file(path: String) -> QrDecodedResult {
        let result = qr::decode_file(&path);
        QrDecodedResult { text: result.text, error: result.error }
    }

    /// 生成二维码并直接写成 PNG 文件；返回 base64 供界面预览。
    pub fn save_png(text: String, ec: String, target: u32, border: u32, path: String) -> QrPngResult {
        let result = qr::save_png(&text, &ec, target, border, &path);
        QrPngResult { data: result.data, size: result.size, error: result.error }
    }
}

/// 图片压缩结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageCompressed {
    /// 压缩后图片的 base64；失败时为空。
    pub data: String,
    /// 宽（像素）。
    pub width: u32,
    /// 高（像素）。
    pub height: u32,
    /// 压缩后字节数。
    pub bytes: u32,
    /// 原始字节数。
    pub original_bytes: u32,
    /// 出错信息，成功时为 null。
    pub error: Option<String>,
}

/// 图片探测结果（只读头部）。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageProbe {
    /// 宽（像素）。
    pub width: u32,
    /// 高（像素）。
    pub height: u32,
    /// 文件字节数。
    pub bytes: u32,
    /// 识别出的格式，如 `png`。
    pub format: String,
    /// 出错信息，成功时为 null。
    pub error: Option<String>,
}

/// 图片工具：真实解码、缩放与重编码。
#[module]
pub struct Image;

#[module]
impl Image {
    /// 压缩图片。`format` 为 `"png" | "jpeg" | "webp"`，`quality` 1–100，
    /// `maxDimension` 为 0 表示不缩放。
    pub fn compress(
        data: String,
        format: String,
        quality: u32,
        keep_alpha: bool,
        max_dimension: u32,
    ) -> ImageCompressed {
        let result = image::compress(&data, &format, quality, keep_alpha, max_dimension);
        ImageCompressed {
            data: result.data,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            original_bytes: result.original_bytes,
            error: result.error,
        }
    }

    /// 按文件压缩：读 `source`、编码后写 `target`，不经过 JS 搬运像素。
    /// 返回压缩后的尺寸与字节数；失败时 `error` 有值。
    pub fn compress_file(
        source: String,
        target: String,
        format: String,
        quality: u32,
        keep_alpha: bool,
        max_dimension: u32,
    ) -> ImageCompressed {
        let result = image::compress_file(&source, &target, &format, quality, keep_alpha, max_dimension);
        ImageCompressed {
            data: result.data,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            original_bytes: result.original_bytes,
            error: result.error,
        }
    }

    /// 读图片头部：尺寸、字节数与格式。
    pub fn probe(path: String) -> ImageProbe {
        let result = image::probe(&path);
        ImageProbe {
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            format: result.format,
            error: result.error,
        }
    }
}

/// 网络采样结果。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct NetSampleResult {
    /// 下载速率（字节/秒）。
    pub rx_per_sec: u32,
    /// 上传速率（字节/秒）。
    pub tx_per_sec: u32,
    /// 累计接收字节。
    pub total_rx: u32,
    /// 累计发送字节。
    pub total_tx: u32,
    /// 网卡数量。
    pub interfaces: u32,
}

/// 网络采样：菜单栏网速。
#[module]
pub struct Net;

#[module]
impl Net {
    /// 采样一次网络速率；第一次调用速率为 0。
    pub fn sample() -> NetSampleResult {
        let sample = net::sample();
        NetSampleResult {
            rx_per_sec: sample.rx_per_sec.min(u32::MAX as u64) as u32,
            tx_per_sec: sample.tx_per_sec.min(u32::MAX as u64) as u32,
            total_rx: sample.total_rx.min(u32::MAX as u64) as u32,
            total_tx: sample.total_tx.min(u32::MAX as u64) as u32,
            interfaces: sample.interfaces,
        }
    }
}

/// 抓包代理状态。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct CaptureStatus {
    /// 是否正在监听。
    pub running: bool,
    /// 监听端口。
    pub port: u32,
    /// 已记录的请求数。
    pub count: u32,
    /// HTTPS 解密（MITM）是否开启。
    pub https_decrypt: bool,
    /// 启动失败时的原因。
    pub error: String,
}

/// 一条抓包记录。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct CaptureEntry {
    /// 自增 id。
    pub id: u32,
    /// 请求方法。
    pub method: String,
    /// 目标主机（可能带端口）。
    pub host: String,
    /// 请求路径。
    pub path: String,
    /// 响应状态码；CONNECT 隧道为 200，连接失败为 0。
    pub status: u32,
    /// 响应体字节数。
    pub size: u32,
    /// 耗时（毫秒）。
    pub time_ms: u32,
    /// `http` 或 `https`。
    pub scheme: String,
    /// 原始请求头。
    pub request_headers: String,
    /// 原始响应头。
    pub response_headers: String,
    /// 请求体预览（最多 4 KB）。
    pub request_body: String,
    /// 响应体预览（最多 4 KB）。
    pub response_body: String,
    /// 备注，例如 HTTPS 隧道未解密。
    pub note: String,
}

/// 一条抓包规则（Mock / 重写 / 拦截）。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct CaptureRule {
    /// 自增 id。
    pub id: u32,
    /// `mock` 直接回包、`rewrite` 改目标地址、`block` 直接拒绝。
    pub kind: String,
    /// URL 匹配模式：`*` 或空表示全部，否则按子串 / 通配符匹配。
    pub pattern: String,
    /// 限定方法；空串表示任意。
    pub method: String,
    /// 是否启用。
    pub enabled: bool,
    /// `mock` 用的状态码，0 表示 200。
    pub status: u32,
    /// `mock` 用的响应体。
    pub body: String,
    /// `rewrite` 用的目标地址（可只写 host，也可写完整 URL）。
    pub target: String,
    /// 已命中次数。
    pub hits: u32,
}

/// 一条被断点挂起、等待人工处置的请求。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct CapturePending {
    /// 挂起 id，放行时回传。
    pub id: u32,
    /// 命中的规则 id。
    pub rule_id: u32,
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
    /// 请求体预览（最多 4 KB）。
    pub body: String,
}

/// 本地 HTTP 抓包代理。
#[module]
pub struct Capture;

#[module]
impl Capture {
    /// 启动代理；端口为 0 时用 8899。
    pub fn start(port: u32) -> CaptureStatus {
        let status = capture::start(port.min(u16::MAX as u32) as u16);
        CaptureStatus {
            running: status.running,
            port: status.port as u32,
            count: status.count,
            https_decrypt: status.https_decrypt,
            error: status.error,
        }
    }

    /// 停止代理。
    pub fn stop() -> CaptureStatus {
        capture::stop();
        let status = capture::status();
        CaptureStatus {
            running: status.running,
            port: status.port as u32,
            count: status.count,
            https_decrypt: status.https_decrypt,
            error: status.error,
        }
    }

    /// 当前状态。
    pub fn status() -> CaptureStatus {
        let status = capture::status();
        CaptureStatus {
            running: status.running,
            port: status.port as u32,
            count: status.count,
            https_decrypt: status.https_decrypt,
            error: status.error,
        }
    }

    /// 清空记录。
    pub fn clear() {
        capture::clear();
    }

    /// 修改一条记录的备注，返回是否命中。
    pub fn set_note(id: u32, note: String) -> bool {
        capture::set_note(id as u64, note)
    }

    /// 开启 / 关闭 HTTPS 解密（MITM）。需先信任 CA 证书，否则浏览器会报证书错误。
    pub fn set_https_decrypt(enabled: bool) {
        capture::set_https_decrypt(enabled);
    }

    /// 当前 HTTPS 解密是否开启。
    pub fn https_decrypt() -> bool {
        capture::https_decrypt()
    }

    /// 导出 MITM 根证书 PEM，供用户安装到系统钥匙串并设为信任。
    pub fn ca_pem() -> String {
        capture::ca_pem()
    }

    /// 按时间倒序返回记录。
    pub fn list() -> Vec<CaptureEntry> {
        capture::list()
            .into_iter()
            .map(|entry| CaptureEntry {
                id: entry.id as u32,
                method: entry.method,
                host: entry.host,
                path: entry.path,
                status: entry.status,
                size: entry.size,
                time_ms: entry.time_ms,
                scheme: entry.scheme,
                request_headers: entry.request_headers,
                response_headers: entry.response_headers,
                request_body: entry.request_body,
                response_body: entry.response_body,
                note: entry.note,
            })
            .collect()
    }

    /// 全部规则（按添加顺序）。
    pub fn rules() -> Vec<CaptureRule> {
        capture::rules().into_iter().map(into_capture_rule).collect()
    }

    /// 新增一条规则，返回带 id 的完整规则。
    pub fn add_rule(kind: String, pattern: String, method: String, status: u32, body: String, target: String) -> CaptureRule {
        into_capture_rule(capture::add_rule(kind, pattern, method, status, body, target))
    }

    /// 删除一条规则。
    pub fn remove_rule(id: u32) {
        capture::remove_rule(id as u64);
    }

    /// 清空全部规则，并释放因此挂起的请求。
    pub fn clear_rules() {
        capture::clear_rules();
    }

    /// 启用 / 停用一条规则。
    pub fn toggle_rule(id: u32, enabled: bool) {
        capture::toggle_rule(id as u64, enabled);
    }

    /// 设置弱网延迟（毫秒，0 表示关闭）。
    pub fn set_delay(ms: u32) {
        capture::set_delay(ms);
    }

    /// 当前弱网延迟（毫秒）。
    pub fn delay() -> u32 {
        capture::delay()
    }

    /// 当前被断点挂起的请求。
    pub fn pending() -> Vec<CapturePending> {
        capture::pending()
            .into_iter()
            .map(|item| CapturePending {
                id: item.id as u32,
                rule_id: item.rule_id as u32,
                method: item.method,
                url: item.url,
                host: item.host,
                path: item.path,
                headers: item.headers,
                body: item.body,
            })
            .collect()
    }

    /// 处置一条挂起请求：`action` 取 `continue` / `abort` / `mock`。
    pub fn decide(id: u32, action: String, status: u32, body: String) {
        capture::decide(id as u64, action, status, body);
    }
}

/// 把内部规则转成给 TSX 的 JsObject。
fn into_capture_rule(rule: capture::Rule) -> CaptureRule {
    CaptureRule {
        id: rule.id as u32,
        kind: rule.kind,
        pattern: rule.pattern,
        method: rule.method,
        enabled: rule.enabled,
        status: rule.status,
        body: rule.body,
        target: rule.target,
        hits: rule.hits,
    }
}

#[cfg(test)]
mod qr_tests {
    use super::*;

    #[test]
    fn generates_non_empty_matrix() {
        let result = Qr::generate("https://example.com".to_string(), "M".to_string());
        assert!(result.error.is_none());
        assert!(result.size > 0);
        assert_eq!(result.rows.len(), result.size as usize);
        assert!(result.rows.iter().all(|r| r.len() == result.size as usize));
    }

    #[test]
    fn empty_text_is_error() {
        let result = Qr::generate("   ".to_string(), "M".to_string());
        assert!(result.error.is_some());
        assert_eq!(result.size, 0);
    }
}
