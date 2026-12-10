//! 图片压缩：解码 → 可选等比缩放 → 按目标格式重新编码。
//! 跨语言只传 base64，避免百万级像素数组在 JS/Rust 之间逐个拷贝。

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::imageops::FilterType as ResizeFilter;
use image::{DynamicImage, ExtendedColorType, ImageEncoder, Rgba};

/// 一次压缩的结果。出错时 `data` 为空。
#[derive(Debug, Clone, PartialEq)]
pub struct Compressed {
    pub data: String,
    pub width: u32,
    pub height: u32,
    pub bytes: u32,
    pub original_bytes: u32,
    pub error: Option<String>,
}

fn failed(message: impl Into<String>, original_bytes: usize) -> Compressed {
    Compressed {
        data: String::new(),
        width: 0,
        height: 0,
        bytes: 0,
        original_bytes: original_bytes as u32,
        error: Some(message.into()),
    }
}

fn flatten_on_white(image: DynamicImage) -> DynamicImage {
    let mut rgba = image.to_rgba8();
    for pixel in rgba.pixels_mut() {
        let Rgba([r, g, b, a]) = *pixel;
        if a == 255 {
            continue;
        }
        let alpha = a as f32 / 255.0;
        let blend = |channel: u8| (channel as f32 * alpha + 255.0 * (1.0 - alpha)).round() as u8;
        *pixel = Rgba([blend(r), blend(g), blend(b), 255]);
    }
    DynamicImage::ImageRgba8(rgba)
}

/// 压缩一张图片。`format` 为 `"png" | "jpeg" | "webp"`；`quality` 1–100。
pub fn compress(base64_data: &str, format: &str, quality: u32, keep_alpha: bool, max_dimension: u32) -> Compressed {
    let raw = match BASE64.decode(base64_data.trim()) {
        Ok(bytes) => bytes,
        Err(error) => return failed(format!("图片数据不是有效的 base64：{error}"), 0),
    };
    let original_bytes = raw.len();
    let mut image = match image::load_from_memory(&raw) {
        Ok(image) => image,
        Err(error) => return failed(format!("无法解码图片：{error}"), original_bytes),
    };

    if max_dimension > 0 && (image.width() > max_dimension || image.height() > max_dimension) {
        image = image.resize(max_dimension, max_dimension, ResizeFilter::Lanczos3);
    }

    let format = format.trim().to_ascii_lowercase();
    let quality = quality.clamp(1, 100);
    let mut output: Vec<u8> = Vec::new();
    let result = match format.as_str() {
        "jpeg" | "jpg" => {
            let flattened = if !keep_alpha || image.color().has_alpha() { flatten_on_white(image) } else { image };
            let rgb = flattened.to_rgb8();
            JpegEncoder::new_with_quality(&mut output, quality as u8).write_image(
                rgb.as_raw(),
                rgb.width(),
                rgb.height(),
                ExtendedColorType::Rgb8,
            )
        }
        "webp" => {
            // image 的 WebP 编码器是无损的；quality 在这里不参与，保留 alpha。
            let rgba = image.to_rgba8();
            image::codecs::webp::WebPEncoder::new_lossless(&mut output).write_image(
                rgba.as_raw(),
                rgba.width(),
                rgba.height(),
                ExtendedColorType::Rgba8,
            )
        }
        _ => {
            let rgba = if keep_alpha { image.to_rgba8() } else { flatten_on_white(image).to_rgba8() };
            PngEncoder::new_with_quality(&mut output, CompressionType::Best, FilterType::Adaptive).write_image(
                rgba.as_raw(),
                rgba.width(),
                rgba.height(),
                ExtendedColorType::Rgba8,
            )
        }
    };

    if let Err(error) = result {
        return failed(format!("编码失败：{error}"), original_bytes);
    }

    let (width, height) = image::load_from_memory(&output).map(|i| (i.width(), i.height())).unwrap_or((0, 0));
    Compressed {
        data: BASE64.encode(&output),
        width,
        height,
        bytes: output.len() as u32,
        original_bytes: original_bytes as u32,
        error: None,
    }
}

/// 一张图片的基本信息（只读头部，不解码像素）。
#[derive(Debug, Clone, PartialEq)]
pub struct Probe {
    pub width: u32,
    pub height: u32,
    pub bytes: u32,
    pub format: String,
    pub error: Option<String>,
}

/// 读图片头部拿尺寸、字节数与格式；失败时 `error` 有值。
pub fn probe(path: &str) -> Probe {
    let meta = match std::fs::metadata(path) {
        Ok(meta) => meta,
        Err(error) => {
            return Probe {
                width: 0,
                height: 0,
                bytes: 0,
                format: String::new(),
                error: Some(format!("读不到文件：{error}")),
            };
        }
    };
    match image::ImageReader::open(path).and_then(|reader| reader.with_guessed_format()) {
        Ok(reader) => {
            let format = reader
                .format()
                .map(|f| f.extensions_str().first().copied().unwrap_or("").to_string())
                .unwrap_or_default();
            match reader.into_dimensions() {
                Ok((width, height)) => Probe { width, height, bytes: meta.len() as u32, format, error: None },
                Err(error) => Probe {
                    width: 0,
                    height: 0,
                    bytes: meta.len() as u32,
                    format,
                    error: Some(format!("读不到尺寸：{error}")),
                },
            }
        }
        Err(error) => Probe {
            width: 0,
            height: 0,
            bytes: meta.len() as u32,
            format: String::new(),
            error: Some(format!("无法识别格式：{error}")),
        },
    }
}

/// 按文件压缩：读源文件 → 解码/缩放/编码 → 写目标文件，全程在 Rust 内完成。
/// 返回压缩后的尺寸、字节数与原始字节数；失败时 `error` 有值且不写目标文件。
pub fn compress_file(
    source: &str,
    target: &str,
    format: &str,
    quality: u32,
    keep_alpha: bool,
    max_dimension: u32,
) -> Compressed {
    let raw = match std::fs::read(source) {
        Ok(bytes) => bytes,
        Err(error) => return failed(format!("读不到源文件：{error}"), 0),
    };
    let original_bytes = raw.len();
    let encoded = BASE64.encode(&raw);
    let result = compress(&encoded, format, quality, keep_alpha, max_dimension);
    if result.error.is_some() {
        return Compressed { original_bytes: original_bytes as u32, ..result };
    }
    let bytes = match BASE64.decode(&result.data) {
        Ok(bytes) => bytes,
        Err(error) => return failed(format!("编码结果损坏：{error}"), original_bytes),
    };
    if let Some(parent) = std::path::Path::new(target).parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            return failed(format!("目录创建失败：{error}"), original_bytes);
        }
    }
    if let Err(error) = std::fs::write(target, &bytes) {
        return failed(format!("写入失败：{error}"), original_bytes);
    }
    Compressed { original_bytes: original_bytes as u32, ..result }
}
