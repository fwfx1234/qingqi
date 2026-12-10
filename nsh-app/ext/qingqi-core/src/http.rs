//! HTTP 能力：请求与下载全部在 Rust 用 reqwest 完成。
//!
//! - `request` 是 `async fn`，返回内核通用 `Outcome`（由绑定层转成宿主可序列化的结果）。
//! - 下载流式写入文件，进度通过 `ProgressSink` trait 回推；内核不认识任何宿主回调类型。
//! 这样绑定层只做 DTO 转换，UI 层只做参数归一与 `HostError` 包装。


use crate::Outcome;
use std::collections::HashMap;
use std::fs::File;
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

fn ok(value: Value) -> Outcome {
    Outcome { ok: true, error: String::new(), data: value.to_string() }
}

fn fail(message: impl Into<String>) -> Outcome {
    Outcome { ok: false, error: message.into(), data: String::new() }
}

/// 正在进行的下载：取消标志放在共享原子里，后台线程轮询。
static DOWNLOADS: Mutex<Option<HashMap<String, Arc<AtomicBool>>>> = Mutex::new(None);

fn cancel_flag(id: &str) -> Arc<AtomicBool> {
    let flag = Arc::new(AtomicBool::new(false));
    let mut guard = DOWNLOADS.lock().unwrap_or_else(|e| e.into_inner());
    let map = guard.get_or_insert_with(HashMap::new);
    map.insert(id.to_string(), flag.clone());
    flag
}

/// 下载进度回推抽象：绑定层实现它，把进度转发给宿主回调。
/// 内核只认识这个 trait，不认识任何 UI 框架的 `Callback` 类型。
pub trait ProgressSink {
    /// 推送一条进度 JSON。
    /// @param data 任务状态 JSON 字符串。
    fn emit(&self, data: String);
}

/// HTTP 能力。插件通过 `qingqi.net` / `qingqi.engines.download` 间接使用。
pub struct Http;

impl Http {
    /// 发起一次 HTTP 请求。4xx/5xx 是正常响应，网络失败才返回 ok=false。
    /// `headers` 为 JSON 对象字符串，`timeoutMs` 毫秒。
    pub async fn request(url: String, method: String, headers: String, body: String, timeout_ms: u64) -> Outcome {
        if url.trim().is_empty() {
            return fail(String::from("请求 URL 不能为空"));
        }
        let started = Instant::now();
        let client = match reqwest::Client::builder().timeout(Duration::from_millis(timeout_ms.max(1))).build() {
            Ok(client) => client,
            Err(error) => return fail(format!("创建 HTTP 客户端失败：{error}")),
        };
        let mut request = client.request(method.parse::<reqwest::Method>().unwrap_or(reqwest::Method::GET), &url);
        let header_map: HashMap<String, String> = serde_json::from_str(&headers).unwrap_or_default();
        for (name, value) in header_map {
            request = request.header(name, value);
        }
        if !body.is_empty() {
            request = request.body(body);
        }
        let response = match request.send().await {
            Ok(response) => response,
            Err(error) if error.is_timeout() => {
                return fail(format!("请求超时：{url}"));
            }
            Err(error) => return fail(format!("请求失败：{url}：{error}")),
        };
        let status = response.status();
        let status_text = status.canonical_reason().unwrap_or("").to_string();
        let response_headers: HashMap<String, String> = response
            .headers()
            .iter()
            .map(|(name, value)| (name.as_str().to_string(), String::from_utf8_lossy(value.as_bytes()).into_owned()))
            .collect();
        let text = match response.text().await {
            Ok(text) => text,
            Err(error) => return fail(format!("读取响应失败：{url}：{error}")),
        };
        ok(json!({
            "status": status.as_u16(),
            "statusText": status_text,
            "headers": response_headers,
            "body": text,
            "timeMs": started.elapsed().as_millis() as u64,
            "size": text.len() as u64,
        }))
    }

    /// 执行一个下载任务：在 nsh core 异步任务里流式写入文件，进度通过 `onProgress` 回调推送。
    /// `onProgress` 的实参是 {@link DownloadTask} 的 JSON 字符串。
    /// 返回最终任务状态：`{id, url, file, name, total, received, status, speed, createdAt}`。
    pub async fn download_start(
        id: String,
        url: String,
        file: String,
        name: String,
        opts: String,
        on_progress: &dyn ProgressSink,
    ) -> Outcome {
        let options: DownloadOptions = serde_json::from_str(&opts).unwrap_or_default();
        let flag = cancel_flag(&id);
        let started = Instant::now();
        let mut task = json!({
            "id": id,
            "url": url,
            "file": file,
            "name": name,
            "total": 0,
            "received": 0,
            "status": "downloading",
            "speed": 0,
            "createdAt": started.elapsed().as_millis() as u64,
        });
        on_progress.emit(task.to_string());
        let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(300));
        if !options.proxy.trim().is_empty() {
            match reqwest::Proxy::all(options.proxy.trim()) {
                Ok(proxy) => builder = builder.proxy(proxy),
                Err(error) => {
                    task["status"] = json!("failed");
                    task["error"] = json!(format!("代理地址无效：{error}"));
                    on_progress.emit(task.to_string());
                    return ok(task);
                }
            }
        }
        let client = match builder.build() {
            Ok(client) => client,
            Err(error) => {
                task["status"] = json!("failed");
                task["error"] = json!(format!("创建客户端失败：{error}"));
                on_progress.emit(task.to_string());
                return ok(task);
            }
        };
        let result = run_download(&client, &url, &file, &flag, &mut task, &options, on_progress).await;
        if let Err(error) = result {
            if task["status"] != json!("paused") {
                task["status"] = json!("failed");
                task["error"] = json!(error);
            }
        }
        task["speed"] =
            json!((task["received"].as_u64().unwrap_or(0) as f64 / started.elapsed().as_secs_f64().max(0.001)) as u64);
        on_progress.emit(task.to_string());
        ok(task)
    }

    /// 取消一个下载任务（下次读取块时停下）。
    pub fn download_cancel(id: String) -> Outcome {
        let mut guard = DOWNLOADS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(map) = guard.as_mut() {
            if let Some(flag) = map.get(&id) {
                flag.store(true, Ordering::SeqCst);
            }
        }
        ok(json!({}))
    }
}

/// 流式下载主体：边收边写文件，按 250ms 节流推送进度。
/// 下载参数（设计稿 s09b）：全局请求头、代理、限速、断点续传。
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DownloadOptions {
    /// 额外请求头，按原样发给服务器。
    pub headers: std::collections::BTreeMap<String, String>,
    /// 代理地址（`http://` / `https://` / `socks5://`）；空串走直连。
    pub proxy: String,
    /// 限速字节/秒；0 表示不限。
    pub speed_limit: u64,
    /// 文件已存在时是否从末尾续传。
    pub resume: bool,
}

async fn run_download(
    client: &reqwest::Client,
    url: &str,
    file: &str,
    flag: &Arc<AtomicBool>,
    task: &mut Value,
    options: &DownloadOptions,
    on_progress: &dyn ProgressSink,
) -> Result<(), String> {
    use futures_util::StreamExt;
    let started = Instant::now();

    // 断点续传：已有文件就从它的长度开始请求 Range。
    let mut received = if options.resume {
        std::fs::metadata(file).map(|meta| meta.len()).unwrap_or(0)
    } else {
        0
    };
    let mut request = client.get(url);
    if received > 0 {
        request = request.header("Range", format!("bytes={received}-"));
    }
    for (key, value) in &options.headers {
        request = request.header(key.as_str(), value.as_str());
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }
    // 服务器不认 Range（回 200 而不是 206）：只能整份重下。
    let resumed = status.as_u16() == 206 && received > 0;
    if !resumed {
        received = 0;
    }
    let total = response.content_length().unwrap_or(0) + received;
    task["total"] = json!(total);
    task["received"] = json!(received);
    if let Some(parent) = std::path::Path::new(file).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let mut output = if resumed {
        std::fs::OpenOptions::new().append(true).open(file).map_err(|e| e.to_string())?
    } else {
        File::create(file).map_err(|e| e.to_string())?
    };
    let mut stream = response.bytes_stream();
    let mut last_emit = Instant::now();
    while let Some(chunk) = stream.next().await {
        if flag.load(Ordering::SeqCst) {
            task["status"] = json!("paused");
            on_progress.emit(task.to_string());
            return Ok(());
        }
        let chunk = chunk.map_err(|e| e.to_string())?;
        output.write_all(&chunk).map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        task["received"] = json!(received);
        task["speed"] = json!((received as f64 / started.elapsed().as_secs_f64().max(0.001)) as u64);
        // 限速：按「已下载字节 / 目标速率」压住时间轴。
        if options.speed_limit > 0 {
            let target = received as f64 / options.speed_limit as f64;
            let elapsed = started.elapsed().as_secs_f64();
            if target > elapsed {
                tokio::time::sleep(Duration::from_secs_f64(target - elapsed)).await;
            }
        }
        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = Instant::now();
            on_progress.emit(task.to_string());
        }
    }
    task["status"] = json!("done");
    task["finishedAt"] = json!(
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64
    );
    Ok(())
}
