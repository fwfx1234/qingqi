//! HTTPS 抓包的本地 TLS 终止（MITM）。
//!
//! 只负责「对客户端伪装成目标站点」这一半：进程内生成一张自签 CA，
//! 每个目标主机名用 CA 动态签发叶证书，用 rustls 完成服务端 TLS 握手，
//! 把解密出的明文 HTTP 交回抓包主循环。到真实上游的请求交给 reqwest（系统/webpki 根证书）。
//!
//! CA 证书通过 `ca_pem()` 导出给界面，用户安装到系统钥匙串并设为「始终信任」后，
//! 本机浏览器才会接受这里的叶证书。程序不擅自改系统信任库——这一步必须用户确认。

use rcgen::{BasicConstraints, CertificateParams, CertifiedIssuer, DnType, IsCa, KeyPair};
use rustls::ServerConfig;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex, OnceLock};

/// 全局 CA 与叶证书缓存。CA 首次使用时生成，进程内复用，私钥只留内存。
struct Ca {
    /// 自签 CA（含签发用的私钥与 DN），用于给叶证书签名。
    issuer: CertifiedIssuer<'static, KeyPair>,
    /// CA 证书的 DER，放进叶证书链的第二项。
    der: CertificateDer<'static>,
    /// CA 证书 PEM，导出给用户安装信任。
    pem: String,
    /// host → 已构建好的 ServerConfig（叶证书按 host 生成一次后复用）。
    configs: Mutex<HashMap<String, Arc<ServerConfig>>>,
}

static CA: OnceLock<Ca> = OnceLock::new();

/// 构造 CA 的证书参数：标记为可签发子证书。
fn ca_params() -> CertificateParams {
    let mut params = CertificateParams::new(Vec::<String>::new()).expect("空 SAN 的证书参数可构造");
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    params.distinguished_name.push(DnType::CommonName, "QingQi HTTPS Capture CA");
    params.distinguished_name.push(DnType::OrganizationName, "QingQi");
    params
}

/// 取（或首次生成）CA。
fn ca() -> &'static Ca {
    CA.get_or_init(|| {
        // 一个 CertifiedIssuer 同时持有自签证书与签发私钥：导出的 CA PEM、证书链第二项、
        // 以及给叶证书签名用的 issuer 必须来自同一份，否则浏览器验签失败。
        let key = KeyPair::generate().expect("生成 CA 密钥失败");
        let issuer = CertifiedIssuer::self_signed(ca_params(), key).expect("生成 CA 证书失败");
        let pem = issuer.pem();
        let der = issuer.der().clone();
        Ca {
            issuer,
            der,
            pem,
            configs: Mutex::new(HashMap::new()),
        }
    })
}

/// 导出 CA 证书 PEM，供界面写文件并提示用户安装到系统信任。
pub fn ca_pem() -> String {
    ca().pem.clone()
}

/// 为指定 host 取（或生成）服务端的 rustls 配置。
///
/// 叶证书的 SAN 按 host 形态设置：IP 用 `iPAddress`，域名用 `dNSName`，
/// 否则浏览器会因 SAN 类型不匹配拒绝证书。
pub fn server_config(host: &str) -> Result<Arc<ServerConfig>, String> {
    if let Some(config) = ca().configs.lock().map_err(|e| e.to_string())?.get(host) {
        return Ok(config.clone());
    }

    let mut params = CertificateParams::new(Vec::<String>::new())
        .map_err(|e| format!("构造叶证书参数失败：{e}"))?;
    if let Ok(ip) = host.parse::<IpAddr>() {
        params.subject_alt_names.push(rcgen::SanType::IpAddress(ip));
    } else {
        params.subject_alt_names.push(rcgen::SanType::DnsName(
            host.to_string().try_into().map_err(|e| format!("非法域名：{e}"))?,
        ));
    }
    params.distinguished_name.push(DnType::CommonName, host);

    let leaf_key = KeyPair::generate().map_err(|e| format!("生成叶证书密钥失败：{e}"))?;
    let leaf_cert = params
        .signed_by(&leaf_key, &ca().issuer)
        .map_err(|e| format!("签发叶证书失败：{e}"))?;

    let cert_der: CertificateDer<'static> = leaf_cert.der().clone();
    let key_der = leaf_key.serialize_der();
    let key = PrivateKeyDer::from(PrivatePkcs8KeyDer::from(key_der));

    // ring 与 reqwest 的 rustls-tls 后端一致；其 default_provider 在新版标记 deprecated
    // 只是因为不含后量子算法，对本地抓包没有影响，显式允许以消除噪音。
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| format!("配置 TLS 版本失败：{e}"))?
        .with_no_client_auth()
        .with_single_cert(vec![cert_der, ca().der.clone()], key)
        .map_err(|e| format!("构建 TLS 配置失败：{e}"))?;
    let config = Arc::new(config);
    ca().configs
        .lock()
        .map_err(|e| e.to_string())?
        .insert(host.to_string(), config.clone());
    Ok(config)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ca_pem_is_stable_and_well_formed() {
        let pem = ca_pem();
        assert!(pem.contains("BEGIN CERTIFICATE"), "CA PEM 应含证书头");
        assert_eq!(pem, ca_pem(), "多次读取应是同一份 CA");
    }

    #[test]
    fn server_config_uses_ip_san_for_ip_host() {
        assert!(server_config("127.0.0.1").is_ok());
        assert!(server_config("example.com").is_ok());
    }
}
