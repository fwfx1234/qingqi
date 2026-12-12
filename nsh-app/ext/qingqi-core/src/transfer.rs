//! 流式 HTTP 下载与 SHA-256 校验。
use crate::Outcome;
use std::{fs, io::Write, path::Path};
use sha2::{Digest, Sha256};
use serde_json::{Value, json};

fn ok(value: Value) -> Outcome {
    Outcome { ok: true, error: String::new(), data: value.to_string() }
}

fn fail(message: impl Into<String>) -> Outcome {
    Outcome { ok: false, error: message.into(), data: String::new() }
}

pub async fn download(url: String, target: String, sha256: String) -> Outcome {
        let client = match reqwest::Client::builder().timeout(std::time::Duration::from_secs(600)).build() {
            Ok(client) => client,
            Err(error) => return fail(format!("创建 HTTP 客户端失败：{error}")),
        };
        let response = match client.get(&url).send().await {
            Ok(response) => response,
            Err(error) => return fail(format!("下载失败：{url}：{error}")),
        };
        if !response.status().is_success() {
            return fail(format!("下载失败：{url}：HTTP {}", response.status().as_u16()));
        }
        if let Some(parent) = Path::new(&target).parent() {
            let _ = fs::create_dir_all(parent);
        }
        let mut file = match fs::File::create(&target) {
            Ok(file) => file,
            Err(error) => return fail(format!("创建文件失败：{target}：{error}")),
        };
        let mut hasher = Sha256::new();
        let mut bytes: u64 = 0;
        let mut response = response;
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    hasher.update(&chunk);
                    bytes += chunk.len() as u64;
                    if let Err(error) = file.write_all(&chunk) {
                        let _ = fs::remove_file(&target);
                        return fail(format!("写入文件失败：{target}：{error}"));
                    }
                }
                Ok(None) => break,
                Err(error) => {
                    let _ = fs::remove_file(&target);
                    return fail(format!("下载中断：{url}：{error}"));
                }
            }
        }
        let digest = format!("{:x}", hasher.finalize());
        if !sha256.is_empty() && !digest.eq_ignore_ascii_case(&sha256) {
            let _ = fs::remove_file(&target);
            return fail(format!("插件包校验失败：期望 {sha256}，实际 {digest}"));
        }
        ok(json!({ "bytes": bytes, "sha256": digest }))
    }
