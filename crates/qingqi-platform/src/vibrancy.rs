//! macOS 毛玻璃（vibrancy）托管。
//!
//! 不使用 GPUI 的 [`gpui::WindowBackgroundAppearance::Blurred`]：GPUI 0.2.2 内部会在
//! contentView 里插入一个 `NSVisualEffectView` 子类 `BlurredView`，并**覆写
//! `-updateLayer`**，递归清空整棵图层树的背景色、隐藏 `CAChameleonLayer`。
//!
//! Apple 在 `NSVisualEffectView` 的 Subclassing Notes 里明确禁止覆写 `draw(_:)` /
//! `updateLayer()`。macOS 26+ 重构了 vibrancy 的合成实现后，这套 hack 会把负责模糊的
//! 图层一起清掉，表现为「窗口仍然半透明，但完全没有模糊」。
//!
//! 因此这里自己挂一个干净的 `NSVisualEffectView` 作为 contentView 的最底层子视图，
//! 并把窗口外观交给 [`gpui::WindowBackgroundAppearance::Transparent`]（同样非 opaque，
//! 但不会再生成 GPUI 那个 `BlurredView`）。

use gpui::Window;

/// 毛玻璃风格，决定 `NSVisualEffectMaterial`。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VibrancyStyle {
    /// 普通整窗毛玻璃（SSH、API 调试等）：`UnderWindowBackground`。
    Window,
    /// 浮层/弹出面板（托盘弹窗、置顶插件窗口）：`Popover`。
    Popup,
    /// 深色 HUD 面板：`HUDWindow`。
    Hud,
}

/// [`apply`] 的结果，只用于日志与兜底决策，调用方通常不需要分支。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VibrancyOutcome {
    /// 本次新建并配置了毛玻璃视图。
    Applied,
    /// 已经挂过，只更新了属性。
    AlreadyApplied,
    /// 非 macOS，或拿不到 NSWindow（窗口已销毁）。
    Unsupported,
    /// 主线程约束不满足等内部错误。
    Failed,
}

impl VibrancyOutcome {
    /// 窗口当前是否确实带有毛玻璃背景。
    pub fn is_active(self) -> bool {
        matches!(self, Self::Applied | Self::AlreadyApplied)
    }
}

/// 给窗口挂上（或更新）毛玻璃背景。**幂等**：重复调用不会叠加视图。
///
/// 只应对 `Transparent`（或 `Blurred`）外观的窗口调用；`Opaque` 窗口的内容会整片盖住
/// 背景视图，调用没有意义。必须在主线程调用 —— GPUI 的 `open_window` build 闭包
/// 就在主线程同步执行，也是唯一推荐的调用点（此时 contentView 已就绪、首帧尚未绘制）。
pub fn apply(window: &Window, style: VibrancyStyle) -> VibrancyOutcome {
    imp::apply(window, style)
}

/// 移除本模块挂的毛玻璃视图（切换成不透明外观时使用）。
pub fn clear(window: &Window) {
    imp::clear(window);
}

/// 打印窗口背景合成状态（窗口属性 + 子视图 + 图层树）。
///
/// 仅在设置了环境变量 `QINGQI_GLASS_DEBUG` 时输出，正常运行零开销。
pub fn dump(window: &Window, tag: &str) {
    imp::dump(window, tag);
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{VibrancyOutcome, VibrancyStyle};
    use gpui::Window;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{MainThreadMarker, MainThreadOnly, msg_send};
    use objc2_app_kit::{
        NSAutoresizingMaskOptions, NSUserInterfaceItemIdentification, NSView,
        NSVisualEffectBlendingMode, NSVisualEffectMaterial, NSVisualEffectState, NSVisualEffectView,
        NSWindow, NSWindowOrderingMode,
    };
    use objc2_foundation::NSString;
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};

    /// 用 identifier 打标：既做幂等判据，也用来把自己挂的视图和 GPUI 的 `BlurredView`
    /// （同样是 `NSVisualEffectView` 子类）区分开。
    const MARKER: &str = "qingqi.vibrancy";

    fn native_window(window: &Window) -> Option<Retained<NSWindow>> {
        let handle = HasWindowHandle::window_handle(window).ok()?;
        let RawWindowHandle::AppKit(handle) = handle.as_raw() else {
            return None;
        };
        // SAFETY: `ns_view` 由 GPUI 的窗口持有，读取期间窗口仍然存活。
        let view = unsafe { handle.ns_view.cast::<NSView>().as_ref() };
        view.window()
    }

    fn material_for(style: VibrancyStyle) -> NSVisualEffectMaterial {
        // 一次性 A/B，无需改代码：
        // QINGQI_GLASS_MATERIAL=selection|sidebar|menu|popover|hud|under|content
        let base = match style {
            VibrancyStyle::Window => NSVisualEffectMaterial::UnderWindowBackground,
            VibrancyStyle::Popup => NSVisualEffectMaterial::Popover,
            VibrancyStyle::Hud => NSVisualEffectMaterial::HUDWindow,
        };
        match std::env::var("QINGQI_GLASS_MATERIAL").ok().as_deref() {
            Some("selection") => NSVisualEffectMaterial::Selection,
            Some("sidebar") => NSVisualEffectMaterial::Sidebar,
            Some("menu") => NSVisualEffectMaterial::Menu,
            Some("popover") => NSVisualEffectMaterial::Popover,
            Some("hud") => NSVisualEffectMaterial::HUDWindow,
            Some("content") => NSVisualEffectMaterial::ContentBackground,
            Some("under") => NSVisualEffectMaterial::UnderWindowBackground,
            _ => base,
        }
    }

    pub fn apply(window: &Window, style: VibrancyStyle) -> VibrancyOutcome {
        let Some(mtm) = MainThreadMarker::new() else {
            tracing::warn!("vibrancy::apply must run on the macOS main thread");
            return VibrancyOutcome::Failed;
        };
        let Some(native) = native_window(window) else {
            return VibrancyOutcome::Unsupported;
        };
        let Some(content) = native.contentView() else {
            return VibrancyOutcome::Unsupported;
        };

        // 自愈：透明外观被意外改成不透明时，模糊会退化成"糊一层黑"。
        if native.isOpaque() {
            native.setOpaque(false);
        }

        let material = material_for(style);
        let marker = NSString::from_str(MARKER);

        // 幂等：先找自己挂过的那个。
        let mut existing: Option<Retained<NSVisualEffectView>> = None;
        let subviews = content.subviews();
        for index in 0..subviews.count() {
            let view = subviews.objectAtIndex(index);
            let is_ours = view
                .identifier()
                .is_some_and(|identifier| identifier.to_string() == MARKER);
            if !is_ours {
                continue;
            }
            match view.downcast::<NSVisualEffectView>() {
                Ok(effect) => {
                    existing = Some(effect);
                    break;
                }
                // 标号被占用但类型不对：清掉重建，保证幂等。
                Err(other) => other.removeFromSuperview(),
            }
        }

        let effect = match existing {
            Some(effect) => effect,
            None => {
                let effect = NSVisualEffectView::initWithFrame(
                    NSVisualEffectView::alloc(mtm),
                    content.bounds(),
                );
                effect.setAutoresizingMask(
                    NSAutoresizingMaskOptions::ViewWidthSizable
                        | NSAutoresizingMaskOptions::ViewHeightSizable,
                );
                effect.setIdentifier(Some(&marker));
                // positioned:Below + relativeTo:nil 落在 index 0，位于 GPUI 的渲染视图之下。
                content.addSubview_positioned_relativeTo(
                    &effect,
                    NSWindowOrderingMode::Below,
                    None,
                );
                effect
            }
        };

        let already_configured = effect.material() == material
            && effect.blendingMode() == NSVisualEffectBlendingMode::BehindWindow
            && effect.state() == NSVisualEffectState::Active;

        if !already_configured {
            effect.setMaterial(material);
            effect.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
            effect.setState(NSVisualEffectState::Active);
        }
        effect.setEmphasized(false);

        dump(window, "vibrancy");

        if already_configured {
            VibrancyOutcome::AlreadyApplied
        } else {
            VibrancyOutcome::Applied
        }
    }

    pub fn clear(window: &Window) {
        let Some(native) = native_window(window) else {
            return;
        };
        let Some(content) = native.contentView() else {
            return;
        };
        let subviews = content.subviews();
        for index in 0..subviews.count() {
            let view = subviews.objectAtIndex(index);
            let is_ours = view
                .identifier()
                .is_some_and(|identifier| identifier.to_string() == MARKER);
            if is_ours {
                view.removeFromSuperview();
            }
        }
    }

    pub fn dump(window: &Window, tag: &str) {
        if std::env::var_os("QINGQI_GLASS_DEBUG").is_none() {
            return;
        }
        let Some(native) = native_window(window) else {
            tracing::info!(tag, "glass dump: no NSWindow");
            return;
        };
        let Some(content) = native.contentView() else {
            tracing::info!(tag, "glass dump: no contentView");
            return;
        };

        tracing::info!(
            tag,
            window_class = %class_name(Retained::as_ptr(&native).cast_mut().cast()),
            opaque = native.isOpaque(),
            "glass dump: window"
        );

        let subviews = content.subviews();
        tracing::info!(
            tag,
            content_class = %class_name(Retained::as_ptr(&content).cast_mut().cast()),
            frame = ?content.frame(),
            subviews = subviews.count(),
            "glass dump: contentView"
        );

        for index in 0..subviews.count() {
            let view = subviews.objectAtIndex(index);
            let ptr: *mut AnyObject = Retained::as_ptr(&view).cast_mut().cast();
            let (material, blending, state) = match view.downcast_ref::<NSVisualEffectView>() {
                Some(effect) => (
                    Some(effect.material().0),
                    Some(effect.blendingMode().0),
                    Some(effect.state().0),
                ),
                None => (None, None, None),
            };
            let identifier = view.identifier().map(|id| id.to_string());
            tracing::info!(
                tag,
                index,
                class = %class_name(ptr),
                frame = ?view.frame(),
                hidden = view.isHidden(),
                identifier = ?identifier,
                material,
                blending,
                state,
                "glass dump: subview"
            );
            // SAFETY: `view` 是本轮 subviews 的强引用，其 layer 在读取期间有效。
            unsafe { dump_layer(ptr, 1, tag) };
        }
    }

    /// 递归打印 CALayer 树，只取 className。
    ///
    /// 刻意不读 `backgroundColor` / `isHidden`：它们在 `CALayer` 上是
    /// `CGColorRef` / `BOOL`，用 `msg_send!` 声明成对象指针会在 debug 构建的
    /// 类型校验里 panic。这里只需要看到「有没有 CAChameleonLayer / CABackdropLayer」。
    ///
    /// # Safety
    ///
    /// `view` 必须是有效的 Objective-C 对象指针。
    unsafe fn dump_layer(view: *mut AnyObject, depth: usize, tag: &str) {
        if view.is_null() || depth > 6 {
            return;
        }
        // SAFETY: 调用方保证 `view` 有效；`layer` 由视图持有，返回值都是 id / NSUInteger。
        unsafe {
            let layer: *mut AnyObject = msg_send![view, layer];
            if layer.is_null() {
                return;
            }
            tracing::info!(
                tag,
                depth,
                class = %class_name(layer),
                "glass dump: layer"
            );

            let sublayers: *mut AnyObject = msg_send![layer, sublayers];
            if sublayers.is_null() {
                return;
            }
            let count: usize = msg_send![sublayers, count];
            for index in 0..count {
                let child: *mut AnyObject = msg_send![sublayers, objectAtIndex: index];
                dump_layer(child, depth + 1, tag);
            }
        }
    }

    fn class_name(object: *mut AnyObject) -> String {
        if object.is_null() {
            return "<nil>".to_string();
        }
        // SAFETY: 调用方保证 `object` 是有效的 Objective-C 对象指针。
        unsafe {
            let object: &AnyObject = &*object;
            object.class().name().to_string_lossy().into_owned()
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::{VibrancyOutcome, VibrancyStyle};
    use gpui::Window;

    pub fn apply(_window: &Window, _style: VibrancyStyle) -> VibrancyOutcome {
        VibrancyOutcome::Unsupported
    }

    pub fn clear(_window: &Window) {}

    pub fn dump(_window: &Window, _tag: &str) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outcome_is_active_only_for_applied_variants() {
        assert!(VibrancyOutcome::Applied.is_active());
        assert!(VibrancyOutcome::AlreadyApplied.is_active());
        assert!(!VibrancyOutcome::Unsupported.is_active());
        assert!(!VibrancyOutcome::Failed.is_active());
    }
}
