//! nshpkg 插件包安装、完整性校验与可选的可信签名验证。
use std::{collections::HashMap, fs, path::{Path, PathBuf}, sync::{Mutex, OnceLock, atomic::{AtomicU64, Ordering}}};
use nsh_core::prelude::*;
use nsh_engine::{Bundle, package::{App, PackageReceipt, PublicKey, TrustStore}};
use sha2::{Digest, Sha256};
use serde_json::{Value, json};
/// 包操作返回值。
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct PluginsOutcome {
    pub ok: bool,
    pub error: String,
    pub data: String,
}

pub(crate) static INSTALL_LOCK: Mutex<()> = Mutex::new(());
static NEXT_TOKEN: AtomicU64 = AtomicU64::new(1);
static PREPARED: OnceLock<Mutex<HashMap<String, PreparedPackage>>> = OnceLock::new();


pub(crate) struct PreparedPackage {
    pub app: App,
    pub bundle: Bundle,
    pub assets: PathBuf,
    receipt: Option<PackageReceipt>,
    root: PathBuf,
}

impl PreparedPackage {
    pub fn accept(&self) -> Result<(), String> {
        let _guard = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
        if let Some(receipt) = &self.receipt {
            trust(&self.root)?.accept_receipt(receipt).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

struct OpenedPackage {
    app: App,
    bundle: Bundle,
    assets: Vec<(String, Vec<u8>)>,
    sha256: String,
    receipt: Option<PackageReceipt>,
}

fn open_package(root: &Path, bytes: &[u8], verify_signature: bool) -> Result<OpenedPackage, String> {
    if verify_signature {
        let package = trust(root)?.verify(bytes, nsh_engine::BYTECODE_VERSION).map_err(|e| e.to_string())?;
        return Ok(OpenedPackage {
            bundle: Bundle::from_package(&package)?, receipt: Some(package.receipt()),
            app: package.app, assets: package.assets, sha256: package.sha256,
        });
    }
    // 关闭签名检查时只运行源码。QuickJS 字节码必须来自经过验证的包。
    read_source_package(bytes)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceHeader {
    app: App,
    min_runtime: String,
    capabilities: Option<Value>,
    files: Vec<SourceFile>,
    #[serde(default)]
    critical: Vec<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceFile {
    path: String,
    kind: String,
    offset: usize,
    size: usize,
    sha256: String,
}

fn read_source_package(bytes: &[u8]) -> Result<OpenedPackage, String> {
    if bytes.len() < 76 || &bytes[..4] != b"NSHP" || u16::from_le_bytes([bytes[4], bytes[5]]) != 1 {
        return Err("无效的 nshpkg 格式".into());
    }
    let header_len = u32::from_le_bytes(bytes[8..12].try_into().map_err(|_| "包头长度无效")?) as usize;
    let start = 12usize.checked_add(header_len).ok_or("包头溢出")?;
    let end = bytes.len() - 64;
    if header_len > 16 * 1024 * 1024 || start > end { return Err("包头越界".into()); }
    let header: SourceHeader = serde_json::from_slice(&bytes[12..start]).map_err(|e| e.to_string())?;
    valid_id(&header.app.id)?;
    if !header.critical.is_empty() { return Err("包包含当前源码加载器尚未支持的关键字段".into()); }
    let minimum = semver::Version::parse(&header.min_runtime).map_err(|e| e.to_string())?;
    if minimum > semver::Version::new(0, 9, 0) { return Err(format!("插件要求 NSH {}", minimum)); }
    let mut offset = 0usize;
    let mut source = None;
    let mut assets = Vec::new();
    let mut names = std::collections::HashSet::new();
    for file in header.files {
        let safe_path = !file.path.is_empty() && !file.path.contains(['\\', ':', '\0'])
            && file.path.split('/').all(|part| !part.is_empty() && part != "." && part != "..");
        if !safe_path || !names.insert(file.path.clone()) { return Err("包资源路径非法或重复".into()); }
        let next = offset.checked_add(file.size).ok_or("资源大小溢出")?;
        if file.offset != offset || next > end - start { return Err("包文件范围非法".into()); }
        let data = &bytes[start + offset..start + next];
        if format!("{:x}", Sha256::digest(data)) != file.sha256 { return Err("包资源哈希不匹配".into()); }
        match file.kind.as_str() {
            "source" => {
                if source.is_some() { return Err("源码入口重复".into()); }
                source = Some(String::from_utf8(data.to_vec()).map_err(|e| e.to_string())?);
            }
            "asset" => assets.push((file.path, data.to_vec())),
            "bytecode" | "sourceMap" => {},
            _ => return Err("包文件类型不受支持".into()),
        }
        offset = next;
    }
    if offset != end - start { return Err("包数据长度不匹配".into()); }
    let mut bundle = Bundle::source(source.ok_or("包缺少源码")?);
    bundle.app_id = Some(header.app.id.clone());
    if let Some(capabilities) = header.capabilities {
        bundle.policy.declared = Some(nsh_engine::parse_capabilities(&capabilities.to_string())?);
    }
    Ok(OpenedPackage { app: header.app, bundle, assets, sha256: format!("{:x}", Sha256::digest(bytes)), receipt: None })
}

fn prepared() -> &'static Mutex<HashMap<String, PreparedPackage>> {
    PREPARED.get_or_init(|| Mutex::new(HashMap::new()))
}

fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty() || !id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'.' || c == b'-') || id == "." || id == ".." {
        return Err("插件 id 非法".into());
    }
    Ok(())
}

fn trust(root: &Path) -> Result<TrustStore, String> {
    let roots: Vec<String> = serde_json::from_str(include_str!("../../../plugin-roots.json")).map_err(|e| e.to_string())?;
    let mut store = TrustStore::open(root.join("trust")).map_err(|e| e.to_string())?;
    for root in roots {
        store.add_root(PublicKey::from_base64(root.trim()).map_err(|e| e.to_string())?);
    }
    Ok(store)
}

fn outcome(result: Result<Value, String>) -> PluginsOutcome {
    match result {
        Ok(data) => PluginsOutcome { ok: true, error: String::new(), data: data.to_string() },
        Err(error) => PluginsOutcome { ok: false, error, data: String::new() },
    }
}

fn descriptor(package: &OpenedPackage) -> Result<Value, String> {
    let descriptors: Vec<_> = package.assets.iter().filter(|(name, _)| name.ends_with("/manifest.json") || name == "manifest.json").collect();
    if descriptors.len() != 1 { return Err("包必须包含唯一的 manifest.json 资源".into()); }
    let mut metadata: Value = serde_json::from_slice(&descriptors[0].1).map_err(|e| e.to_string())?;
    if metadata["id"] != package.app.id { return Err("插件清单 id 与签名包身份不一致".into()); }
    valid_id(&package.app.id)?;
    if metadata["manifest"]["name"].as_str().is_none_or(str::is_empty) { return Err("插件名称缺失".into()); }
    let api = metadata["manifest"]["apiVersion"].as_str().unwrap_or("1.0");
    if api != "1.0" { return Err(format!("不支持的插件 API {api}")); }
    metadata["version"] = json!(package.app.version);
    metadata["build"] = json!(package.app.build);
    metadata["sha256"] = json!(package.sha256);
    Ok(metadata)
}

fn install(file: &Path, root: &Path, verify_signature: bool) -> Result<Value, String> {
    let _guard = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
    let bytes = fs::read(file).map_err(|e| e.to_string())?;
    let verified = open_package(root, &bytes, verify_signature)?;
    let mut metadata = descriptor(&verified)?;
    let dir = root.join("packages").join(&verified.app.id).join(&verified.sha256);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let destination = dir.join("plugin.nshpkg");
    if !destination.exists() {
        fs::write(dir.join("plugin.nshpkg.part"), &bytes).map_err(|e| e.to_string())?;
        fs::rename(dir.join("plugin.nshpkg.part"), &destination).map_err(|e| e.to_string())?;
    }
    metadata["package"] = json!(destination);
    let record = root.join("packages").join(&verified.app.id).join("current.json");
    let pending = record.with_extension("json.part");
    fs::write(&pending, metadata.to_string()).map_err(|e| e.to_string())?;
    fs::rename(pending, record).map_err(|e| e.to_string())?;
    Ok(metadata)
}

/// 文件夹里递归找 `.nshpkg` 的最大层数：够覆盖 `dist/plugins`、`plugins/<id>/dist`，
/// 又不至于误扫整个用户目录。
const PACKAGE_SCAN_DEPTH: usize = 2;

/// 递归收集 `dir` 下的 `.nshpkg`，跳过隐藏目录、`node_modules` 与 `target`。
fn collect_packages(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) -> Result<(), String> {
    if depth > PACKAGE_SCAN_DEPTH { return Ok(()); }
    let mut entries: Vec<_> = fs::read_dir(dir).map_err(|e| e.to_string())?.collect::<Result<_, _>>().map_err(|e| e.to_string())?;
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if path.is_dir() {
            if name.starts_with('.') || matches!(name.as_str(), "node_modules" | "target") { continue; }
            collect_packages(&path, depth + 1, out)?;
        } else if path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("nshpkg")) {
            out.push(path);
        }
    }
    Ok(())
}

/// 把用户选的路径展开成待安装的包列表：单文件原样返回，文件夹扫出全部 `.nshpkg`。
fn package_files(path: &Path) -> Result<Vec<PathBuf>, String> {
    let metadata = fs::metadata(path).map_err(|error| format!("读不到 {}：{error}", path.display()))?;
    if metadata.is_file() {
        if path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("nshpkg")) {
            return Ok(vec![path.to_path_buf()]);
        }
        return Err(format!("不是 .nshpkg 插件包：{}", path.display()));
    }
    if !metadata.is_dir() {
        return Err(format!("不是插件包或文件夹：{}", path.display()));
    }
    let mut files = Vec::new();
    collect_packages(path, 0, &mut files)?;
    files.sort();
    if files.is_empty() {
        return Err("所选文件夹里没有 .nshpkg 插件包".into());
    }
    Ok(files)
}

/// 安装单文件或文件夹里的全部包；单个包失败不影响其余包，结果逐条返回。
fn install_path(path: &Path, root: &Path, verify_signature: bool) -> Result<Value, String> {
    let mut installed = Vec::new();
    let mut failed = Vec::new();
    for file in package_files(path)? {
        match install(&file, root, verify_signature) {
            Ok(metadata) => installed.push(metadata),
            Err(error) => failed.push(json!({ "file": file.to_string_lossy(), "error": error })),
        }
    }
    Ok(json!({ "installed": installed, "failed": failed }))
}

fn record(root: &Path, id: &str) -> Result<Value, String> {
    valid_id(id)?;
    let bytes = fs::read(root.join("packages").join(id).join("current.json")).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

pub(crate) fn take_prepared(token: &str) -> Result<PreparedPackage, String> {
    prepared().lock().map_err(|e| e.to_string())?.remove(token).ok_or_else(|| "插件加载凭据已失效".into())
}

/// 原生签名插件包管理。
#[module]
pub struct PackagePlugins;

#[module]
impl PackagePlugins {
    /// 下载索引或原生包并校验 SHA-256。
    pub async fn download(url: String, target: String, sha256: String) -> PluginsOutcome {
        let result = qingqi_core::transfer::download(url, target, sha256).await;
        PluginsOutcome { ok: result.ok, error: result.error, data: result.data }
    }

    /// 验证本地包并原子更新安装记录。
    pub async fn install(file: String, root: String, verify_signature: bool) -> PluginsOutcome {
        outcome(tokio::task::spawn_blocking(move || install(Path::new(&file), Path::new(&root), verify_signature)).await.map_err(|e| e.to_string()).and_then(|result| result))
    }

    /// 选择一个本地 `.nshpkg` 或装包文件夹，返回 JSON `{ path }`；取消时 `path` 为空。
    ///
    /// `kind` 为 `"file"` 时只选文件，`"folder"` 时只选文件夹，其余同时允许。
    /// 文件夹走独立的 `OpenDialog::folders()`：macOS 上给文件对话框挂了扩展名过滤后，
    /// 文件夹偶尔会变灰无法确认，单独一条路径最稳。
    pub async fn pick_path(kind: String) -> PluginsOutcome {
        let dialog = match kind.as_str() {
            "file" => nsh_core::file_dialog::OpenDialog::files()
                .multiple(false)
                .filter(nsh_core::file_dialog::FileFilter::new("QingQi 插件包", ["nshpkg"])),
            "folder" => nsh_core::file_dialog::OpenDialog::folders().multiple(false),
            _ => nsh_core::file_dialog::OpenDialog::files_and_folders().multiple(false),
        };
        match pick_paths(dialog).await {
            Ok(Some(paths)) => outcome(Ok(json!({
                "path": paths.first().map(|path| path.to_string_lossy().into_owned()).unwrap_or_default()
            }))),
            Ok(None) => outcome(Ok(json!({ "path": "" }))),
            Err(error) => outcome(Err(error)),
        }
    }

    /// 安装一个本地包，或文件夹里的全部 `.nshpkg`；返回 `{ installed, failed }`。
    pub async fn install_path(path: String, root: String, verify_signature: bool) -> PluginsOutcome {
        outcome(
            tokio::task::spawn_blocking(move || install_path(Path::new(&path), Path::new(&root), verify_signature))
                .await
                .map_err(|e| e.to_string())
                .and_then(|result| result),
        )
    }

    /// 列出已经安装的原生插件。
    pub fn list(root: String) -> PluginsOutcome {
        outcome((|| {
            let dir = Path::new(&root).join("packages");
            if !dir.exists() { return Ok(json!({ "items": [] })); }
            let mut items = Vec::new();
            for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let id = entry.file_name().to_string_lossy().into_owned();
                if entry.path().join("current.json").is_file() { items.push(record(Path::new(&root), &id)?); }
            }
            Ok(json!({ "items": items }))
        })())
    }

    /// 后台再次验证包，返回只能消费一次的运行凭据。
    pub async fn prepare(root: String, id: String, verify_signature: bool) -> PluginsOutcome {
        outcome(tokio::task::spawn_blocking(move || {
            let _guard = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
            let root = PathBuf::from(root);
            let current = record(&root, &id)?;
            let hash = current["sha256"].as_str().ok_or("安装记录缺少哈希")?;
            if hash.len() != 64 || !hash.bytes().all(|c| c.is_ascii_hexdigit()) { return Err("安装哈希非法".into()); }
            let bytes = fs::read(root.join("packages").join(&id).join(hash).join("plugin.nshpkg")).map_err(|e| e.to_string())?;
            let opened = open_package(&root, &bytes, verify_signature)?;
            if opened.app.id != id || opened.sha256 != hash { return Err("安装包与记录不匹配".into()); }
            descriptor(&opened)?;
            let assets = root.join("assets").join(&id).join(&opened.sha256);
            fs::create_dir_all(&assets).map_err(|e| e.to_string())?;
            for (name, data) in &opened.assets {
                let destination = assets.join(name);
                if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                fs::write(destination, data).map_err(|e| e.to_string())?;
            }
            let package = PreparedPackage { app: opened.app, bundle: opened.bundle, assets, receipt: opened.receipt, root };
            if package.app.id != id { return Err("包身份不匹配".into()); }
            let token = NEXT_TOKEN.fetch_add(1, Ordering::Relaxed).to_string();
            prepared().lock().map_err(|e| e.to_string())?.insert(token.clone(), package);
            Ok(json!({ "token": token }))
        }).await.map_err(|e| e.to_string()).and_then(|result| result))
    }

    /// 放弃尚未使用的凭据。
    pub fn discard(token: String) {
        if let Ok(mut packages) = prepared().lock() { packages.remove(&token); }
    }

    /// 删除安装记录和包，保留信任库中的 build 记录。
    pub fn remove(root: String, id: String) -> PluginsOutcome {
        outcome((|| {
            valid_id(&id)?;
            let _guard = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
            let dir = Path::new(&root).join("packages").join(id);
            if dir.exists() { fs::remove_dir_all(dir).map_err(|e| e.to_string())?; }
            Ok(json!({}))
        })())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nsh_engine::{BundleCode, package::{Contents, SecretKey, build, certify}};

    fn fixture() -> Vec<u8> {
        let root = SecretKey::generate().unwrap();
        let release = SecretKey::generate().unwrap();
        let certificate = certify(&root, &release.public(), &["com.qingqi.*".into()], 0, u64::MAX);
        let contents = Contents {
            app: App { id: "com.qingqi.test".into(), name: "Test".into(), version: "1.0.0".into(), build: 1 },
            capabilities: None,
            source: "console.log('source');".into(),
            bytecode: Some((vec![1, 2, 3], nsh_engine::BYTECODE_VERSION.into())),
            source_map: None,
            assets: vec![("manifest.json".into(), br#"{"id":"com.qingqi.test","manifest":{"name":"Test","apiVersion":"1.0"}}"#.to_vec())],
            min_runtime: Some("0.9.0".into()),
        };
        build(&contents, &release, &certificate).unwrap()
    }

    #[test]
    fn disabled_verification_uses_source_even_with_invalid_signature() {
        let mut bytes = fixture();
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        let package = open_package(Path::new("unused"), &bytes, false).unwrap();
        assert!(matches!(package.bundle.code, BundleCode::Source(_)));
        assert!(package.receipt.is_none());
        assert_eq!(descriptor(&package).unwrap()["id"], "com.qingqi.test");
    }

    #[test]
    fn enabled_verification_rejects_unknown_signer() {
        let root = std::env::temp_dir().join(format!("qingqi-signature-test-{}", std::process::id()));
        let bytes = fixture();
        assert!(open_package(&root, &bytes, true).is_err());
        assert!(open_package(&root, &bytes, false).is_ok());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn disabled_verification_still_rejects_corrupt_content() {
        let mut bytes = fixture();
        let header_len = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        bytes[12 + header_len] ^= 1;
        assert!(read_source_package(&bytes).err().unwrap().contains("哈希"));
    }

    #[test]
    fn disabled_verification_rejects_truncated_package() {
        let bytes = fixture();
        for length in [0, 4, 11, 75, bytes.len() - 65] {
            assert!(read_source_package(&bytes[..length]).is_err());
        }
    }
}
