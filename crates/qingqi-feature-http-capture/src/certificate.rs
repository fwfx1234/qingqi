use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
};

#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};

use anyhow::Context;
use rcgen::{BasicConstraints, CertificateParams, DnType, IsCa, KeyPair, KeyUsagePurpose};

use crate::model::CertificateStatus;
use qingqi_plugin::storage::AppPaths;

/// 根 CA 证书管理器。
///
/// 负责生成/加载/导出用于 HTTPS 中间人解密的根 CA 证书。
/// 证书和私钥持久化到 `feature_dir("http-capture")/ca/` 目录下。
pub struct CaManager {
    ca_dir: PathBuf,
    cert_path: PathBuf,
    key_path: PathBuf,
    mobile_cert_path: PathBuf,
    status: CertificateStatus,
    /// 已加载的 CA 密钥对
    ca_key: Option<KeyPair>,
    /// CA 证书参数（用于重建 Issuer）
    ca_params: Option<CertificateParams>,
}

impl CaManager {
    /// 创建 CaManager 并确保根 CA 证书存在（不存在则自动生成）。
    pub fn new(paths: AppPaths) -> anyhow::Result<Self> {
        let ca_dir = paths.feature_dir("http-capture").join("ca");
        fs::create_dir_all(&ca_dir).context("无法创建 CA 证书目录")?;

        let cert_path = ca_dir.join("qingqi-ca-cert.pem");
        let key_path = ca_dir.join("qingqi-ca-key.pem");
        let mobile_cert_path = ca_dir.join("qingqi-ca-cert.crt");

        let mut manager = Self {
            ca_dir,
            cert_path,
            key_path,
            mobile_cert_path,
            status: CertificateStatus::NotGenerated,
            ca_key: None,
            ca_params: None,
        };

        // 尝试加载或生成证书
        manager.ensure_ca()?;
        manager.refresh_status();

        Ok(manager)
    }

    /// 确保根 CA 证书存在。若文件不存在则生成新的自签名 CA。
    pub fn ensure_ca(&mut self) -> anyhow::Result<()> {
        if self.cert_path.exists() && self.key_path.exists() {
            // 从文件加载
            check_key_permissions(&self.key_path).context("检查 CA 私钥文件权限失败")?;
            let cert_pem = fs::read_to_string(&self.cert_path).context("读取 CA 证书文件失败")?;
            let key_pem = fs::read_to_string(&self.key_path).context("读取 CA 私钥文件失败")?;

            let key = KeyPair::from_pem(&key_pem).context("解析 CA 私钥 PEM 失败")?;
            self.ensure_mobile_cert_export_from_pem(&cert_pem)?;

            // 重建 CertificateParams（生成时使用的 CA 参数）
            let mut params = CertificateParams::default();
            params
                .distinguished_name
                .push(DnType::CommonName, "Qingqi HTTPS Capture CA");
            params
                .distinguished_name
                .push(DnType::OrganizationName, "Qingqi");
            params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
            params.key_usages = vec![
                KeyUsagePurpose::KeyCertSign,
                KeyUsagePurpose::CrlSign,
                KeyUsagePurpose::DigitalSignature,
            ];
            self.ca_params = Some(params);
            self.ca_key = Some(key);
            self.status = CertificateStatus::Generated;
        } else {
            // 生成新的根 CA
            self.generate_ca()?;
            self.status = CertificateStatus::Generated;
        }

        Ok(())
    }

    /// 生成新的自签名根 CA 证书。
    fn generate_ca(&mut self) -> anyhow::Result<()> {
        let mut params = CertificateParams::default();
        params
            .distinguished_name
            .push(DnType::CommonName, "Qingqi HTTPS Capture CA");
        params
            .distinguished_name
            .push(DnType::OrganizationName, "Qingqi");
        params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
        params.key_usages = vec![
            KeyUsagePurpose::KeyCertSign,
            KeyUsagePurpose::CrlSign,
            KeyUsagePurpose::DigitalSignature,
        ];

        let key = KeyPair::generate().context("生成 CA 密钥对失败")?;
        let ca = params.self_signed(&key).context("CA 自签名失败")?;

        // 持久化到文件
        fs::write(&self.cert_path, ca.pem()).context("写入 CA 证书文件失败")?;
        write_private_key(&self.key_path, &key.serialize_pem()).context("写入 CA 私钥文件失败")?;
        fs::write(&self.mobile_cert_path, ca.pem()).context("写入 CA 证书 CRT 文件失败")?;

        self.ca_params = Some(params);
        self.ca_key = Some(key);

        Ok(())
    }

    /// 返回 PEM 编码的证书内容（供导出）。
    pub fn cert_pem(&self) -> anyhow::Result<Vec<u8>> {
        let pem_str = fs::read_to_string(&self.cert_path).context("读取证书文件失败")?;
        Ok(pem_str.into_bytes())
    }

    /// 返回 DER 编码的证书内容（iOS/Android 系统安装器对 .crt/.cer 要求 DER）。
    pub fn cert_der(&self) -> anyhow::Result<Vec<u8>> {
        let pem_str = fs::read_to_string(&self.cert_path).context("读取证书文件失败")?;
        pem_body_to_der(&pem_str).ok_or_else(|| anyhow::anyhow!("解析 CA 证书 PEM 失败"))
    }

    /// 证书文件路径。
    pub fn cert_file_path(&self) -> &Path {
        &self.cert_path
    }

    /// 移动端更容易识别的证书文件路径（PEM 编码 .crt）。
    pub fn mobile_cert_file_path(&self) -> &Path {
        &self.mobile_cert_path
    }

    /// 证书目录路径。
    pub fn ca_dir(&self) -> &Path {
        &self.ca_dir
    }

    /// 私钥文件路径。
    pub fn key_file_path(&self) -> &Path {
        &self.key_path
    }

    /// 当前证书状态。
    pub fn status(&self) -> CertificateStatus {
        self.status
    }

    /// 刷新证书安装状态检测。
    pub fn refresh_status(&mut self) {
        if self.ca_key.is_none() {
            self.status = CertificateStatus::NotGenerated;
            return;
        }

        if self.check_installed() {
            self.status = CertificateStatus::Installed;
        } else {
            self.status = CertificateStatus::Generated;
        }
    }

    /// 检测证书是否已安装到系统信任存储。
    ///
    /// macOS: 使用 `security find-certificate` 命令
    /// 其他平台: 返回 false（需手动检测）
    pub fn check_installed(&self) -> bool {
        #[cfg(target_os = "macos")]
        {
            match Command::new("security")
                .args([
                    "find-certificate",
                    "-c",
                    "Qingqi HTTPS Capture CA",
                    "/Library/Keychains/System.keychain",
                ])
                .output()
            {
                Ok(output) => output.status.success(),
                Err(_) => {
                    // 也检查登录钥匙串
                    if let Ok(home) = std::env::var("HOME") {
                        let login_keychain =
                            format!("{}/Library/Keychains/login.keychain-db", home);
                        Command::new("security")
                            .args([
                                "find-certificate",
                                "-c",
                                "Qingqi HTTPS Capture CA",
                                &login_keychain,
                            ])
                            .output()
                            .map(|o| o.status.success())
                            .unwrap_or(false)
                    } else {
                        false
                    }
                }
            }
        }

        #[cfg(target_os = "windows")]
        {
            Command::new("certutil")
                .args(["-store", "Root", "Qingqi HTTPS Capture CA"])
                .output()
                .map(|output| output.status.success())
                .unwrap_or(false)
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            // Linux: 桌面发行版信任库差异较大，保守返回 false。
            false
        }
    }

    /// 获取安装引导命令。
    pub fn install_command(&self) -> Option<String> {
        #[cfg(target_os = "macos")]
        {
            Some(format!(
                "sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain \"{}\"",
                self.cert_file_path().display()
            ))
        }

        #[cfg(target_os = "windows")]
        {
            Some(format!(
                "certutil -addstore -f Root \"{}\"",
                self.mobile_cert_file_path().display()
            ))
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            None
        }
    }

    /// 获取 CA 证书的 `KeyPair` 引用（供 hudsucker RcgenAuthority 使用）。
    pub fn key_pair(&self) -> anyhow::Result<&KeyPair> {
        self.ca_key
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("CA 密钥尚未生成"))
    }

    /// 读取证书 PEM 字符串（供导出等用途）。
    pub fn cert_pem_str(&self) -> anyhow::Result<String> {
        fs::read_to_string(&self.cert_path).context("读取证书 PEM 文件失败")
    }

    /// 获取 CA 证书参数引用（供构建 `Issuer<'static, KeyPair>`）。
    pub fn ca_params(&self) -> anyhow::Result<&CertificateParams> {
        self.ca_params
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("CA 证书参数尚未初始化"))
    }

    /// 重新加载密钥对（获取 owned KeyPair，因为 KeyPair 不实现 Clone）。
    pub fn load_key_pair(&self) -> anyhow::Result<KeyPair> {
        let key_pem = fs::read_to_string(&self.key_path).context("读取 CA 私钥文件失败")?;
        KeyPair::from_pem(&key_pem).context("解析 CA 私钥 PEM 失败")
    }

    fn ensure_mobile_cert_export_from_pem(&self, cert_pem: &str) -> anyhow::Result<()> {
        if self.mobile_cert_path.exists() {
            return Ok(());
        }

        fs::write(&self.mobile_cert_path, cert_pem).context("写入 CA 证书 CRT 文件失败")?;
        Ok(())
    }
}

/// 从 PEM 文本中提取第一个证书的 DER 字节。
///
/// 只做 base64 解码，不做 ASN.1 校验；解析失败返回 `None`，由调用方回退到 PEM。
fn pem_body_to_der(pem: &str) -> Option<Vec<u8>> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};

    let body: String = pem
        .lines()
        .filter(|line| !line.trim_start().starts_with("-----"))
        .flat_map(|line| line.split_whitespace())
        .collect();
    if body.is_empty() {
        return None;
    }
    STANDARD.decode(body).ok()
}

/// 写入私钥文件并强制收紧权限到 `0o600`。
///
/// Unix 上使用 `mode(0o600)` 创建并用 `set_permissions` 修正已存在文件。
/// 仅返回 I/O 错误，绝不泄露密钥材料。
fn write_private_key(path: &Path, pem: &str) -> io::Result<()> {
    #[cfg(unix)]
    {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)?;
        io::Write::write_all(&mut file, pem.as_bytes())?;
        file.sync_all()?;
        // 覆盖已存在文件时 mode 可能受 umask 影响，显式再收紧
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
        Ok(())
    }
    #[cfg(not(unix))]
    {
        fs::write(path, pem)
    }
}

/// 检查已有私钥文件权限，若比 `0o600` 更宽松则自动收紧。
/// 任何检查或修复失败都会阻止私钥继续加载。
fn check_key_permissions(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        let meta = fs::metadata(path)?;
        let mode = meta.permissions().mode() & 0o777;
        if mode != 0o600 {
            tracing::warn!("CA 私钥文件权限过宽 (mode={:04o})，自动收紧为 0o600", mode);
            fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
        }
    }
    #[cfg(not(unix))]
    {
        fs::metadata(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_paths() -> AppPaths {
        let dir = std::env::temp_dir().join(format!(
            "qingqi-ca-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::create_dir_all(&dir);
        AppPaths::for_test(dir)
    }

    #[test]
    fn ca_manager_creates_ca_on_first_run() {
        let paths = temp_paths();
        let mgr = CaManager::new(paths).unwrap();

        assert!(mgr.cert_file_path().exists());
        assert!(mgr.mobile_cert_file_path().exists());
        assert!(mgr.key_file_path().exists());
        assert_eq!(mgr.status(), CertificateStatus::Generated);

        let pem = mgr.cert_pem().unwrap();
        let pem_str = String::from_utf8_lossy(&pem);
        assert!(pem_str.contains("BEGIN CERTIFICATE"));
        assert!(pem_str.contains("END CERTIFICATE"));
    }

    #[test]
    fn ca_manager_loads_existing_ca() {
        let paths = temp_paths();
        let mgr1 = CaManager::new(paths.clone()).unwrap();
        let cert_content = std::fs::read_to_string(mgr1.cert_file_path()).unwrap();

        // 重新打开应该从文件加载
        let mgr2 = CaManager::new(paths).unwrap();
        let loaded = std::fs::read_to_string(mgr2.cert_file_path()).unwrap();
        assert_eq!(cert_content, loaded);
    }

    #[test]
    fn cert_pem_returns_valid_pem() {
        let paths = temp_paths();
        let mgr = CaManager::new(paths).unwrap();
        let pem = mgr.cert_pem().unwrap();
        assert!(!pem.is_empty());
    }

    #[test]
    fn cert_der_is_decoded_from_pem() {
        let paths = temp_paths();
        let mgr = CaManager::new(paths).unwrap();
        let der = mgr.cert_der().unwrap();

        // DER 是二进制：以 ASN.1 SEQUENCE (0x30) 开头，且长度与 PEM 内容匹配。
        assert_eq!(der.first().copied(), Some(0x30));
        assert!(der.len() > 200, "DER 长度异常: {}", der.len());
    }

    #[cfg(unix)]
    #[test]
    fn write_private_key_has_mode_0o600() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!(
            "qingqi-ca-perm-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::create_dir_all(&dir);
        let key_path = dir.join("test-key.pem");
        let pem = "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n";
        write_private_key(&key_path, pem).unwrap();

        let mode = fs::metadata(&key_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "新生成私钥权限应为 0o600");
    }

    #[cfg(unix)]
    #[test]
    fn existing_key_0o644_gets_restricted_to_0o600() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!(
            "qingqi-ca-fixperm-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::create_dir_all(&dir);
        let key_path = dir.join("test-key.pem");
        let pem = "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n";
        fs::write(&key_path, pem).unwrap();
        fs::set_permissions(&key_path, fs::Permissions::from_mode(0o644)).unwrap();

        // 模拟 CaManager 加载路径：先 write 创建 manager，再检查权限收紧逻辑
        check_key_permissions(&key_path).unwrap();

        let mode = fs::metadata(&key_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "0o644 的私钥应被收紧为 0o600");
    }

    #[test]
    fn key_permission_check_propagates_metadata_errors() {
        let missing = std::env::temp_dir().join(format!(
            "qingqi-ca-missing-key-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        assert!(check_key_permissions(&missing).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn write_private_key_fails_on_nonwritable_dir() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!(
            "qingqi-ca-nowrite-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::create_dir_all(&dir);
        let key_path = dir.join("test-key.pem");
        let pem = "-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n";

        // 移除目录写权限
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o500)).unwrap();

        let result = write_private_key(&key_path, pem);
        assert!(result.is_err(), "不可写目录写入应返回错误");

        // 恢复权限以便清理
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
        let _ = fs::remove_dir_all(&dir);
    }
}
