//! 二维码生成：从原 qingqi-feature-qr-code 平移的纯 Rust 算法。
//! 矩阵编码成 0/1 字符串交给 TSX 用 Canvas 绘制，避免跨语言数组类型限制。

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use image::{GrayImage, ImageBuffer, Rgba, RgbaImage};
use qrcode::{Color, EcLevel, QrCode};

/// 二维码 PNG 的结果。
#[derive(Debug, Clone, PartialEq)]
pub struct QrPng {
    pub data: String,
    pub size: u32,
    pub error: Option<String>,
}

/// 二维码识别的结果。
#[derive(Debug, Clone, PartialEq)]
pub struct QrDecoded {
    pub text: String,
    pub error: Option<String>,
}

/// 一次二维码生成的结果。
#[derive(Debug, Clone, PartialEq)]
pub struct QrMatrix {
    /// 矩阵边长（模块数）。
    pub size: usize,
    /// 逐行的 0/1 字符串，`1` 表示深色模块。
    pub rows: Vec<String>,
}

/// 把界面上的纠错级别映射为 qrcode 的 EcLevel，未知值回退到 M。
pub fn ec_level(value: &str) -> EcLevel {
    match value.trim().to_ascii_uppercase().as_str() {
        "L" => EcLevel::L,
        "Q" => EcLevel::Q,
        "H" => EcLevel::H,
        _ => EcLevel::M,
    }
}

/// 生成二维码矩阵。空内容返回 Err。
pub fn generate(text: &str, ec: &str) -> Result<QrMatrix, String> {
    let normalized = text.trim();
    if normalized.is_empty() {
        return Err("请输入要生成二维码的文本".to_string());
    }
    let qr = QrCode::with_error_correction_level(normalized.as_bytes(), ec_level(ec))
        .map_err(|e| format!("二维码生成失败: {e:?}"))?;
    let size = qr.width();
    let colors = qr.to_colors();
    let rows = (0..size)
        .map(|row| {
            (0..size)
                .map(|col| {
                    let idx = row * size + col;
                    if colors.get(idx).copied() == Some(Color::Dark) { '1' } else { '0' }
                })
                .collect()
        })
        .collect();
    Ok(QrMatrix { size, rows })
}

/// 把二维码渲染成 PNG 字节。`target` 是图片边长（像素），`border` 是静区模块数。
///
/// 这是生成侧的唯一实现：`png` 与 `save_png` 都从这里取字节，
/// 避免「预览用一套编码、落盘用另一套」导致两张图不一致。
pub fn png_bytes(text: &str, ec: &str, target: u32, border: u32) -> Result<(Vec<u8>, u32), String> {
    let matrix = generate(text, ec)?;
    let border = border.min(32);
    let modules = matrix.size as u32 + border * 2;
    let target = target.clamp(64, 2048);
    let scale = (target / modules).max(1);
    let side = modules * scale;
    let mut canvas: RgbaImage = ImageBuffer::from_pixel(side, side, Rgba([255, 255, 255, 255]));
    for (y, row) in matrix.rows.iter().enumerate() {
        for (x, cell) in row.bytes().enumerate() {
            if cell != b'1' {
                continue;
            }
            let left = (x as u32 + border) * scale;
            let top = (y as u32 + border) * scale;
            for py in top..top + scale {
                for px in left..left + scale {
                    canvas.put_pixel(px, py, Rgba([26, 26, 26, 255]));
                }
            }
        }
    }
    let mut bytes: Vec<u8> = Vec::new();
    let encoder = image::codecs::png::PngEncoder::new(&mut bytes);
    use image::ImageEncoder;
    encoder
        .write_image(canvas.as_raw(), canvas.width(), canvas.height(), image::ExtendedColorType::Rgba8)
        .map_err(|error| format!("二维码图片编码失败：{error}"))?;
    Ok((bytes, side))
}

/// 把二维码渲染成 PNG（base64）。
pub fn png(text: &str, ec: &str, target: u32, border: u32) -> QrPng {
    match png_bytes(text, ec, target, border) {
        Ok((bytes, side)) => QrPng { data: BASE64.encode(&bytes), size: side, error: None },
        Err(error) => QrPng { data: String::new(), size: 0, error: Some(error) },
    }
}

/// 把二维码直接写成 PNG 文件；父目录不存在时自动创建。返回 base64 供界面预览。
pub fn save_png(text: &str, ec: &str, target: u32, border: u32, path: &str) -> QrPng {
    let (bytes, side) = match png_bytes(text, ec, target, border) {
        Ok(pair) => pair,
        Err(error) => {
            return QrPng { data: String::new(), size: 0, error: Some(error) };
        }
    };
    if let Some(parent) = std::path::Path::new(path).parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            return QrPng { data: String::new(), size: 0, error: Some(format!("创建目录失败：{error}")) };
        }
    }
    if let Err(error) = std::fs::write(path, &bytes) {
        return QrPng { data: String::new(), size: 0, error: Some(format!("写入图片失败：{error}")) };
    }
    QrPng { data: BASE64.encode(&bytes), size: side, error: None }
}

/// 从图片字节识别二维码，逐个检测到的定位图形尝试解码。
pub fn decode_bytes(raw: &[u8]) -> QrDecoded {
    let image = match image::load_from_memory(raw) {
        Ok(image) => image,
        Err(error) => {
            return QrDecoded { text: String::new(), error: Some(format!("无法解码图片：{error}")) };
        }
    };
    let gray: GrayImage = image.to_luma8();
    let mut prepared = rqrr::PreparedImage::prepare(gray);
    let grids = prepared.detect_grids();
    for grid in grids {
        if let Ok((_meta, content)) = grid.decode() {
            return QrDecoded { text: content, error: None };
        }
    }
    QrDecoded {
        text: String::new(), error: Some("没有识别到二维码，换一张更清晰的图片试试".to_string())
    }
}

/// 从图片（base64）识别二维码。
pub fn decode(base64_data: &str) -> QrDecoded {
    // 兼容 data URL：`data:image/png;base64,xxxx` 只取逗号之后的部分。
    let payload = match base64_data.split_once(";base64,") {
        Some((_, rest)) => rest,
        None => base64_data,
    };
    match BASE64.decode(payload.trim()) {
        Ok(bytes) => decode_bytes(&bytes),
        Err(error) => {
            QrDecoded { text: String::new(), error: Some(format!("图片数据不是有效的 base64：{error}")) }
        }
    }
}

/// 从本地图片文件识别二维码；文件读取与解码全部在 Rust 侧完成。
pub fn decode_file(path: &str) -> QrDecoded {
    match std::fs::read(path) {
        Ok(bytes) => decode_bytes(&bytes),
        Err(error) => QrDecoded { text: String::new(), error: Some(format!("读取图片失败：{path}：{error}")) },
    }
}
