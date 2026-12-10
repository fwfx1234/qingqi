//! 显示器模式：直接问 CoreGraphics 要真实模式表，并用 `CGDisplaySetDisplayMode` 真的切过去。
//!
//! 原 GPUI 工程里 `set_display_mode` 是 `bail!("not yet implemented")`，这里补上；
//! 枚举部分与原实现同源（`CGDisplayCopyAllDisplayModes`）。

use serde_json::{Value, json};

/// 一台显示器。
pub struct Descriptor {
    pub id: u32,
    pub name: String,
    pub builtin: bool,
    /// 当前模式：像素尺寸与点尺寸。
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub point_width: u32,
    pub point_height: u32,
    pub scale: f64,
    pub hz: f64,
}

/// 一个可切换的模式。
pub struct Mode {
    /// 在同一次 `modes()` 里的下标，`set_mode` 用它指回同一个 `CGDisplayModeRef`。
    pub index: usize,
    pub point_width: u32,
    pub point_height: u32,
    pub pixel_width: u32,
    pub pixel_height: u32,
    pub hz: f64,
    pub hidpi: bool,
    pub current: bool,
}

fn hz_fix(value: f64) -> f64 {
    // CoreGraphics 对内置屏常常报 0，四舍五入到 2 位，0 保留为 0（前端显示"系统未报告"）。
    if value <= 1.0 { 0.0 } else { (value * 100.0).round() / 100.0 }
}

pub fn list() -> Vec<Descriptor> {
    #[cfg(target_os = "macos")]
    {
        macos::list()
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

pub fn modes(id: u32) -> Vec<Mode> {
    #[cfg(target_os = "macos")]
    {
        macos::modes(id)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = id;
        Vec::new()
    }
}

pub fn set_mode(id: u32, index: usize) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        macos::set_mode(id, index)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (id, index);
        Err("仅 macOS 支持切换显示模式".into())
    }
}

pub fn descriptors_json() -> Value {
    Value::Array(
        list()
            .into_iter()
            .map(|d| {
                json!({
                    "id": d.id,
                    "name": d.name,
                    "builtin": d.builtin,
                    "width": d.pixel_width,
                    "height": d.pixel_height,
                    "pointWidth": d.point_width,
                    "pointHeight": d.point_height,
                    "scale": d.scale,
                    "hz": hz_fix(d.hz),
                })
            })
            .collect(),
    )
}

pub fn modes_json(id: u32) -> Value {
    Value::Array(
        modes(id)
            .into_iter()
            .map(|m| {
                json!({
                    "index": m.index,
                    "width": m.point_width,
                    "height": m.point_height,
                    "pixelWidth": m.pixel_width,
                    "pixelHeight": m.pixel_height,
                    "hz": hz_fix(m.hz),
                    "hidpi": m.hidpi,
                    "current": m.current,
                })
            })
            .collect(),
    )
}

#[cfg(target_os = "macos")]
mod macos {
    use std::ffi::c_void;

    type CGDirectDisplayID = u32;
    type CGError = i32;
    type CGDisplayModeRef = *mut c_void;

    const K_CG_ERROR_SUCCESS: CGError = 0;

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGGetActiveDisplayList(
            max_displays: u32,
            displays: *mut CGDirectDisplayID,
            matching_display_count: *mut u32,
        ) -> CGError;
        fn CGMainDisplayID() -> CGDirectDisplayID;
        fn CGDisplayIsBuiltin(display: CGDirectDisplayID) -> i32;
        fn CGDisplayPixelsWide(display: CGDirectDisplayID) -> isize;
        fn CGDisplayPixelsHigh(display: CGDirectDisplayID) -> isize;
        fn CGDisplayCopyAllDisplayModes(display: CGDirectDisplayID, options: *const c_void) -> *const c_void;
        fn CGDisplayCopyDisplayMode(display: CGDirectDisplayID) -> CGDisplayModeRef;
        fn CGDisplayModeGetPixelWidth(mode: CGDisplayModeRef) -> isize;
        fn CGDisplayModeGetPixelHeight(mode: CGDisplayModeRef) -> isize;
        fn CGDisplayModeGetWidth(mode: CGDisplayModeRef) -> isize;
        fn CGDisplayModeGetHeight(mode: CGDisplayModeRef) -> isize;
        fn CGDisplayModeGetRefreshRate(mode: CGDisplayModeRef) -> f64;
        fn CGDisplaySetDisplayMode(
            display: CGDirectDisplayID,
            mode: CGDisplayModeRef,
            options: *const c_void,
        ) -> CGError;
        fn CGDisplayVendorNumber(display: CGDirectDisplayID) -> u32;
        fn CGDisplayModelNumber(display: CGDirectDisplayID) -> u32;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(cf: *const c_void);
        fn CFArrayGetCount(theArray: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(theArray: *const c_void, idx: isize) -> *const c_void;
    }

    fn active_ids() -> Vec<CGDirectDisplayID> {
        unsafe {
            let mut ids = vec![0u32; 16];
            let mut count = 0u32;
            let error = CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count);
            if error == K_CG_ERROR_SUCCESS {
                ids.truncate(count as usize);
                ids
            } else {
                let main = CGMainDisplayID();
                if main != 0 { vec![main] } else { Vec::new() }
            }
        }
    }

    fn mode_of(display: CGDirectDisplayID) -> Option<(u32, u32, u32, u32, f64)> {
        unsafe {
            let mode = CGDisplayCopyDisplayMode(display);
            if mode.is_null() {
                return None;
            }
            let pixel_width = CGDisplayModeGetPixelWidth(mode) as u32;
            let pixel_height = CGDisplayModeGetPixelHeight(mode) as u32;
            let width = CGDisplayModeGetWidth(mode) as u32;
            let height = CGDisplayModeGetHeight(mode) as u32;
            let hz = CGDisplayModeGetRefreshRate(mode);
            CFRelease(mode.cast());
            Some((width, height, pixel_width, pixel_height, hz))
        }
    }

    fn current_mode_id(display: CGDirectDisplayID) -> Option<usize> {
        let current = mode_of(display)?;
        unsafe {
            let modes_ref = CGDisplayCopyAllDisplayModes(display, std::ptr::null());
            if modes_ref.is_null() {
                return None;
            }
            let count = CFArrayGetCount(modes_ref);
            let mut found = None;
            for i in 0..count {
                let mode = CFArrayGetValueAtIndex(modes_ref, i) as CGDisplayModeRef;
                if mode.is_null() {
                    continue;
                }
                let pw = CGDisplayModeGetPixelWidth(mode) as u32;
                let ph = CGDisplayModeGetPixelHeight(mode) as u32;
                let w = CGDisplayModeGetWidth(mode) as u32;
                let h = CGDisplayModeGetHeight(mode) as u32;
                let hz = CGDisplayModeGetRefreshRate(mode);
                if (w, h, pw, ph) == (current.0, current.1, current.2, current.3) && (hz - current.4).abs() < 1.0 {
                    found = Some(i as usize);
                    break;
                }
            }
            CFRelease(modes_ref.cast());
            found
        }
    }

    fn display_name(display: CGDirectDisplayID, builtin: bool) -> String {
        if builtin {
            return "内置显示屏".to_string();
        }
        let vendor = unsafe { CGDisplayVendorNumber(display) };
        let product = unsafe { CGDisplayModelNumber(display) };
        if vendor == 0 && product == 0 {
            "外接显示器".to_string()
        } else {
            format!("外接显示器 {vendor:04X}:{product:04X}")
        }
    }

    pub fn list() -> Vec<super::Descriptor> {
        let mut out = Vec::new();
        for id in active_ids() {
            let builtin = unsafe { CGDisplayIsBuiltin(id) } != 0;
            let (width, height, pixel_width, pixel_height, hz) = mode_of(id).unwrap_or_else(|| {
                (
                    unsafe { CGDisplayPixelsWide(id) } as u32,
                    unsafe { CGDisplayPixelsHigh(id) } as u32,
                    unsafe { CGDisplayPixelsWide(id) } as u32,
                    unsafe { CGDisplayPixelsHigh(id) } as u32,
                    0.0,
                )
            });
            let scale = if width > 0 { pixel_width as f64 / width as f64 } else { 1.0 };
            out.push(super::Descriptor {
                id,
                name: display_name(id, builtin),
                builtin,
                pixel_width,
                pixel_height,
                point_width: width,
                point_height: height,
                scale,
                hz,
            });
        }
        out
    }

    pub fn modes(display: CGDirectDisplayID) -> Vec<super::Mode> {
        let current = current_mode_id(display);
        unsafe {
            let modes_ref = CGDisplayCopyAllDisplayModes(display, std::ptr::null());
            if modes_ref.is_null() {
                return Vec::new();
            }
            let count = CFArrayGetCount(modes_ref);
            let mut out = Vec::new();
            for i in 0..count {
                let mode = CFArrayGetValueAtIndex(modes_ref, i) as CGDisplayModeRef;
                if mode.is_null() {
                    continue;
                }
                let pixel_width = CGDisplayModeGetPixelWidth(mode) as u32;
                let pixel_height = CGDisplayModeGetPixelHeight(mode) as u32;
                let width = CGDisplayModeGetWidth(mode) as u32;
                let height = CGDisplayModeGetHeight(mode) as u32;
                let hz = CGDisplayModeGetRefreshRate(mode);
                out.push(super::Mode {
                    index: i as usize,
                    point_width: width,
                    point_height: height,
                    pixel_width,
                    pixel_height,
                    hz,
                    hidpi: pixel_width == width * 2 && pixel_height == height * 2,
                    current: current == Some(i as usize),
                });
            }
            CFRelease(modes_ref.cast());
            out
        }
    }

    pub fn set_mode(display: CGDirectDisplayID, index: usize) -> Result<(), String> {
        // 内置屏一律不动：笔记本内屏改分辨率会把整个桌面缩放、耗电和菜单栏
        // 都一起带偏，而且用户改完常常找不回来。这个插件只服务外接显示器。
        if unsafe { CGDisplayIsBuiltin(display) } != 0 {
            return Err("内置屏不支持在这里切换分辨率，请使用系统设置的「显示器」面板".into());
        }
        unsafe {
            let modes_ref = CGDisplayCopyAllDisplayModes(display, std::ptr::null());
            if modes_ref.is_null() {
                return Err("这台显示器没有可用的模式表".into());
            }
            let count = CFArrayGetCount(modes_ref);
            if (index as isize) >= count {
                CFRelease(modes_ref.cast());
                return Err(format!("模式下标越界：{index}"));
            }
            let mode = CFArrayGetValueAtIndex(modes_ref, index as isize) as CGDisplayModeRef;
            let error = CGDisplaySetDisplayMode(display, mode, std::ptr::null());
            CFRelease(modes_ref.cast());
            if error == K_CG_ERROR_SUCCESS {
                Ok(())
            } else {
                Err(format!("CoreGraphics 拒绝了这次切换（错误码 {error}）"))
            }
        }
    }
}
