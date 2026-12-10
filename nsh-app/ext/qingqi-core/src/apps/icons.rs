//! 应用图标：与 GPUI `qingqi-platform::apps` 同一套提取与校验规则。
//!
//! icns 先用 `iconutil` 拆 iconset 取最大 PNG（保留 Retina 细节），其余格式直接解码；
//! 统一裁掉透明边再缩放到 64px，写入 `<cache>/app_icons/<hash>-v2.png`。
//! 加载缓存时解码校验，损坏或空文件会被删掉并回退到占位首字。

use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    process::Command,
};

use image::{DynamicImage, ImageReader};

use super::{InstalledApp, plist_string, read_info_plist};

/// 缓存图标边长：启动器里按 18–28pt 显示，64px 足够 2x 屏。
const ICON_SIZE_PX: u32 = 64;
/// 缓存命名版本：与缓存文件一一对应，格式变一次就加一。
const ICON_CACHE_VERSION: u8 = 2;
/// 判定「透明」的 alpha 阈值，裁边时忽略近乎全透明的像素。
const TRIM_ALPHA_THRESHOLD: u8 = 8;

/// 补齐缺失的图标（已有且可解码的跳过）。
pub fn populate(apps: &mut [InstalledApp], icons_dir: &Path) {
    if fs::create_dir_all(icons_dir).is_err() {
        return;
    }
    for app in apps.iter_mut() {
        if app.icon_path.is_some() {
            continue;
        }
        app.icon_path = extract(Path::new(&app.path), icons_dir);
    }
}

/// 清掉指向破损缓存文件的图标路径（文件不存在 / 空 / 解不开）。
pub fn clear_broken(apps: &mut [InstalledApp]) {
    for app in apps.iter_mut() {
        if let Some(path) = app.icon_path.as_deref()
            && validate_cached_icon(Path::new(path)).is_none()
        {
            app.icon_path = None;
        }
    }
}

fn extract(app: &Path, icons_dir: &Path) -> Option<String> {
    let info = read_info_plist(app);
    let source = find_icon_source(app, &info)?;
    convert_to_png(&source, &icon_cache_path(app, icons_dir)).ok()
}

fn icon_cache_path(app: &Path, icons_dir: &Path) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    app.to_string_lossy().hash(&mut hasher);
    icons_dir.join(format!("{:016x}-v{ICON_CACHE_VERSION}.png", hasher.finish()))
}

/// 从 Info.plist 声明的图标名出发找到真实文件；都没有时退回 Resources 里第一个 icns。
fn find_icon_source(app: &Path, info: &plist::Dictionary) -> Option<PathBuf> {
    let resources = app.join("Contents").join("Resources");
    let mut candidates = Vec::new();
    if let Some(icon) = plist_string(info, "CFBundleIconFile") {
        candidates.push(icon);
    }
    if let Some(icon) = plist_string(info, "CFBundleIconName") {
        candidates.push(icon);
    }
    if let Some(plist::Value::Dictionary(icons)) = info.get("CFBundleIcons")
        && let Some(plist::Value::Dictionary(primary)) = icons.get("CFBundlePrimaryIcon")
        && let Some(plist::Value::Array(files)) = primary.get("CFBundleIconFiles")
    {
        candidates.extend(files.iter().filter_map(plist::Value::as_string).map(ToOwned::to_owned));
    }

    for candidate in candidates {
        if let Some(icon) = resolve_resource(&resources, &candidate) {
            return Some(icon);
        }
    }

    fs::read_dir(&resources)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.extension().and_then(|ext| ext.to_str()) == Some("icns"))
}

fn resolve_resource(resources: &Path, value: &str) -> Option<PathBuf> {
    let raw = value.trim();
    if raw.is_empty() {
        return None;
    }
    let raw_path = Path::new(raw);
    if raw_path.is_absolute() && raw_path.is_file() {
        return Some(raw_path.to_path_buf());
    }

    let mut names = vec![raw.to_string()];
    if raw_path.extension().is_none() {
        names.push(format!("{raw}.icns"));
        names.push(format!("{raw}.png"));
    }
    names.into_iter().map(|name| resources.join(name)).find(|candidate| candidate.is_file())
}

fn convert_to_png(source: &Path, out: &Path) -> Result<String, String> {
    if source.extension().and_then(|ext| ext.to_str()) == Some("icns")
        && let Ok(path) = convert_icns(source, out)
    {
        return Ok(path);
    }
    convert_with_image(source, out)
}

/// icns 里通常是多尺寸位图，交给 iconutil 拆开后取面积最大的那张。
fn convert_icns(source: &Path, out: &Path) -> Result<String, String> {
    let temp = std::env::temp_dir().join(format!("qingqi-app-icon-{}-{:016x}", std::process::id(), hash_path(out)));
    let _ = fs::remove_dir_all(&temp);
    fs::create_dir_all(&temp).map_err(|error| error.to_string())?;
    let iconset = temp.join("icon.iconset");

    let output = Command::new("iconutil")
        .arg("-c")
        .arg("iconset")
        .arg(source)
        .arg("-o")
        .arg(&iconset)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        let _ = fs::remove_dir_all(&temp);
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }

    let mut pngs = fs::read_dir(&iconset)
        .map_err(|error| error.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("png"))
        .collect::<Vec<_>>();
    pngs.sort();

    let best = pngs
        .into_iter()
        .max_by_key(|path| {
            ImageReader::open(path)
                .ok()
                .and_then(|reader| reader.with_guessed_format().ok())
                .and_then(|reader| reader.decode().ok())
                .map(|image| image.width() * image.height())
                .unwrap_or(0)
        })
        .ok_or_else(|| String::from("icns 里没有可用的 png"))?;

    let result = convert_with_image(&best, out);
    let _ = fs::remove_dir_all(&temp);
    result
}

fn convert_with_image(source: &Path, out: &Path) -> Result<String, String> {
    let image = ImageReader::open(source)
        .map_err(|error| error.to_string())?
        .with_guessed_format()
        .map_err(|error| error.to_string())?
        .decode()
        .map_err(|error| error.to_string())?;
    save_icon_image(image, out)
}

fn save_icon_image(image: DynamicImage, out: &Path) -> Result<String, String> {
    if let Some(valid) = validate_cached_icon(out) {
        return Ok(valid);
    }
    let trimmed = trim_transparent_padding(&image).unwrap_or(image);
    let resized = trimmed.thumbnail(ICON_SIZE_PX, ICON_SIZE_PX);
    resized.save(out).map_err(|error| error.to_string())?;
    Ok(out.to_string_lossy().to_string())
}

fn trim_transparent_padding(image: &DynamicImage) -> Option<DynamicImage> {
    let rgba = image.to_rgba8();
    let (width, height) = rgba.dimensions();
    if width == 0 || height == 0 {
        return None;
    }

    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0;
    let mut max_y = 0;
    let mut found = false;

    for (x, y, pixel) in rgba.enumerate_pixels() {
        if pixel.0[3] <= TRIM_ALPHA_THRESHOLD {
            continue;
        }
        found = true;
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    }
    if !found {
        return None;
    }

    let crop_width = max_x - min_x + 1;
    let crop_height = max_y - min_y + 1;
    if crop_width == width && crop_height == height {
        return None;
    }
    Some(image.crop_imm(min_x, min_y, crop_width, crop_height))
}

fn validate_cached_icon(path: &Path) -> Option<String> {
    if !path.exists() {
        return None;
    }
    let meta = path.metadata().ok()?;
    if meta.len() == 0 {
        let _ = fs::remove_file(path);
        return None;
    }
    if ImageReader::open(path)
        .ok()
        .and_then(|reader| reader.with_guessed_format().ok())
        .and_then(|reader| reader.decode().ok())
        .is_none()
    {
        let _ = fs::remove_file(path);
        return None;
    }
    Some(path.to_string_lossy().to_string())
}

fn hash_path(path: &Path) -> u64 {
    let mut hasher = DefaultHasher::new();
    path.to_string_lossy().hash(&mut hasher);
    hasher.finish()
}

#[cfg(test)]
mod tests {
    use image::{ImageBuffer, Rgba};

    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("qingqi-icons-{name}-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn trim_transparent_padding_crops_to_visible_pixels() {
        let mut image = ImageBuffer::from_pixel(8, 8, Rgba([0, 0, 0, 0]));
        for y in 2..6 {
            for x in 1..5 {
                image.put_pixel(x, y, Rgba([255, 0, 0, 255]));
            }
        }
        let cropped = trim_transparent_padding(&DynamicImage::ImageRgba8(image)).expect("should crop");
        assert_eq!(cropped.width(), 4);
        assert_eq!(cropped.height(), 4);
    }

    #[test]
    fn broken_cache_files_are_removed() {
        let dir = temp_dir("broken");
        let empty = dir.join("empty.png");
        fs::write(&empty, b"").expect("write empty");
        assert_eq!(validate_cached_icon(&empty), None);
        assert!(!empty.exists());

        let corrupt = dir.join("corrupt.png");
        fs::write(&corrupt, b"not-a-png").expect("write corrupt");
        assert_eq!(validate_cached_icon(&corrupt), None);
        assert!(!corrupt.exists());
    }

    #[test]
    fn valid_png_passes_validation() {
        let dir = temp_dir("valid");
        let path = dir.join("ok.png");
        DynamicImage::ImageRgba8(ImageBuffer::from_pixel(4, 4, Rgba([255, 0, 0, 255]))).save(&path).expect("save");
        assert!(validate_cached_icon(&path).is_some());
    }

    #[test]
    fn icon_cache_path_is_versioned() {
        let path = icon_cache_path(Path::new("/Applications/Safari.app"), Path::new("/tmp/icons"));
        assert!(path.to_string_lossy().ends_with("-v2.png"));
    }
}
