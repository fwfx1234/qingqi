//! 菜单栏网速项：一个**独立于** nsh 托盘的 `NSStatusItem`。
//!
//! 为什么要自己建一项：nsh 的 `Tray` 一个应用只能有一个，图标和文字绑在同一个
//! 状态栏项里，既做不到「下载/上传上下两行」，也做不到「图标与网速分开」。
//! 这里在 nsh 的图标项旁边再放一个纯文字项，只画速率，点击时置位一个标志，
//! JS 侧轮询取走（`take_click`）后弹出详情窗。
//!
//! 三个容易踩的细节：
//! - **定宽**：项目长度按「最宽一行」的模板算好后固定住，数字与单位切换都不会让整项左右抽动。
//! - **全等宽字体 + 右对齐**：箭头、数字、小数点、单位都按同一字宽排布，两行严格同列。
//! - **不强制行高**：让 AppKit 按字体自然行高排版，不用硬压行高把字形挤出基线。
//! - **整体下移**：`NSStatusItem` 的按钮按首行基线定位两行文字，天然偏上，
//!   故用 `NSBaselineOffsetAttributeName` 负值把两行一起往下挪到与图标齐平。
//!
//! 采样与展示策略仍归 TS（`core/net-speed.ts`），本模块只负责「把几行字画到菜单栏」。
//! 非 macOS 平台上全部是空实现，保证 TS 契约在各平台一致。

/// 点击标志：跨线程共享（按钮回调在主线程置位，JS 线程读取）。
static CLICKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// 状态栏项最近一次的位置（JSON），由主线程在 `set` 时算好，供 JS 线程读取。
static BOUNDS: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

#[cfg(target_os = "macos")]
mod imp {
    use std::cell::RefCell;

    use objc2::{MainThreadMarker, MainThreadOnly, define_class, msg_send, rc::Retained, runtime::NSObject, sel};
    use objc2_app_kit::{
        NSBaselineOffsetAttributeName, NSColor, NSFont, NSFontAttributeName, NSFontWeightRegular,
        NSForegroundColorAttributeName, NSMutableParagraphStyle, NSParagraphStyleAttributeName,
        NSScreen, NSStatusBar, NSStatusBarButton, NSStatusItem,
        NSTextAlignment, NSVariableStatusItemLength,
    };
    use objc2_foundation::{
        NSAttributedString, NSMutableAttributedString, NSNumber, NSObjectProtocol, NSRange, NSString,
    };

    /// 字号：菜单栏默认 13pt，两行得留出行距；10pt 既能放大又不至于顶出菜单栏。
    const FONT_SIZE: f64 = 10.0;
    /// 单行文字的基线偏移（负值 = 往下）。单行按它自己的基线定位，NSStatusBarButton
    /// 默认垂直居中，额外下移反而会偏下；这里给一个很小的负值做像素级微调，
    /// 让 10pt 数字与旁边的托盘图标视觉齐平。
    const VERTICAL_OFFSET_ONE_LINE: f64 = -1.0;
    /// 两行文字整体下移的点数（负值 = 往下）。`NSStatusItem` 按钮按首行基线
    /// 定位 attributedTitle，两行会天然偏上；这里把整块挪到与托盘图标齐平。
    /// 还嫌高就调得更负，嫌低就往 0 收。
    const VERTICAL_OFFSET_TWO_LINES: f64 = -5.0;

    thread_local! {
        static ITEM: RefCell<Option<Item>> = const { RefCell::new(None) };
    }

    struct Item {
        status: Retained<NSStatusItem>,
        target: Retained<SpeedTarget>,
    }

    impl Drop for Item {
        fn drop(&mut self) {
            NSStatusBar::systemStatusBar().removeStatusItem(&self.status);
        }
    }

    define_class!(
        /// 状态栏项的按钮目标（按钮不 retain 它，由 `Item` 持有）。
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[ivars = ()]
        #[name = "QingqiSpeedTarget"]
        struct SpeedTarget;

        unsafe impl NSObjectProtocol for SpeedTarget {}

        impl SpeedTarget {
            #[unsafe(method(speedClicked:))]
            fn clicked(&self, _sender: Option<&NSObject>) {
                super::CLICKED.store(true, std::sync::atomic::Ordering::Release);
            }
        }
    );

    /// 两行文字（上：下行，下：上行）；`visible` 为假时移除这一项。
    pub fn set(top: String, bottom: String, visible: bool) {
        let Some(mtm) = MainThreadMarker::new() else {
            // 不在主线程：状态栏只能在主线程动，静默跳过（下一次采样会再来）。
            return;
        };
        if !visible {
            ITEM.with(|slot| *slot.borrow_mut() = None);
            return;
        }
        let mut slot = ITEM.with(|slot| slot.borrow_mut().take());
        {
            let item = slot.get_or_insert_with(|| {
                let status =
                    NSStatusBar::systemStatusBar().statusItemWithLength(NSVariableStatusItemLength);
                let target = unsafe { msg_send![super(SpeedTarget::alloc(mtm).set_ivars(())), init] };
                Item { status, target }
            });
            if let Some(button) = item.status.button(mtm) {
                unsafe {
                    button.setTarget(Some(&*item.target as _));
                    button.setAction(Some(sel!(speedClicked:)));
                }
                button.setToolTip(Some(&NSString::from_str("QingQi · 网络速率，点击查看详情")));
                apply(item, &button, &top, &bottom);
            }
        }
        ITEM.with(|cell| *cell.borrow_mut() = slot);
        if let Ok(mut cache) = super::BOUNDS.lock() {
            *cache = bounds();
        }
    }

    /// 取走一次点击（没有点击返回 false）。
    pub fn take_click() -> bool {
        super::CLICKED.swap(false, std::sync::atomic::Ordering::AcqRel)
    }

    /// 状态栏项在屏幕上的位置（点，左上角原点），用于把弹窗摆在它下面。
    pub fn bounds() -> String {
        let Some(mtm) = MainThreadMarker::new() else {
            return String::new();
        };
        let Some(frame) = ITEM.with(|slot| {
            let slot = slot.borrow();
            let item = slot.as_ref()?;
            let button = item.status.button(mtm)?;
            let window = button.window()?;
            Some(window.frame())
        }) else {
            return String::new();
        };
        let screen_height = NSScreen::mainScreen(mtm)
            .map(|screen| screen.frame().size.height)
            .unwrap_or(0.0);
        let x = frame.origin.x;
        let y = screen_height - (frame.origin.y + frame.size.height);
        format!(
            "{{\"x\":{:.1},\"y\":{:.1},\"width\":{:.1},\"height\":{:.1}}}",
            x, y, frame.size.width, frame.size.height
        )
    }

    /// 画标题：等宽字体 + 按行数选对齐方式，宽度交给系统自适应。
    /// 宽度稳定（不抖动）不再靠这里定死 status item 长度，而是由 TS 侧把
    /// 数字 / 单位拼成固定字符数，文字自然等宽，这里用 `NSVariableStatusItemLength`
    /// 让项紧贴文字、不留左右大空白。
    fn apply(_item: &mut Item, button: &NSStatusBarButton, top: &str, bottom: &str) {
        let whole = if bottom.is_empty() {
            top.to_string()
        } else {
            format!("{top}\n{bottom}")
        };
        if whole.trim().is_empty() {
            button.setTitle(&NSString::new());
            return;
        }
        let text = attributed(&whole);
        let attributed: &NSAttributedString = &text;
        button.setAttributedTitle(attributed);
    }

    /// 把一段文字包成带字体 / 颜色 / 段落样式的富文本。
    fn attributed(text: &str) -> Retained<NSMutableAttributedString> {
        let value = NSMutableAttributedString::from_nsstring(&NSString::from_str(text));
        let units = text.encode_utf16().count();
        let range = NSRange::new(0, units);
        let two_lines = text.contains('\n');
        // SAFETY: 只是读一个 AppKit 导出的常量权重。
        let font = unsafe {
            NSFont::monospacedSystemFontOfSize_weight(FONT_SIZE, NSFontWeightRegular)
        };
        let style = NSMutableParagraphStyle::new();
        // 横排（单行）左对齐，让文字贴着状态栏项左缘、不留右侧大空白；
        // 竖排（两行）右对齐，两行的数字 / 单位 / 小数点严格同列。
        style.setAlignment(if two_lines { NSTextAlignment::Right } else { NSTextAlignment::Left });
        if two_lines {
            // 两行贴紧：把行高压到字体自然行高附近，去掉段落默认的额外行距。
            style.setMinimumLineHeight(11.0);
            style.setMaximumLineHeight(11.0);
        }
        // 单行与两行的基线需求不同：单行默认已居中，几乎不用动；两行按首行基线
        // 定位会偏上，需要更大的负值下移。按是否含换行分别取偏移。
        let offset = if two_lines { VERTICAL_OFFSET_TWO_LINES } else { VERTICAL_OFFSET_ONE_LINE };
        // SAFETY: 属性值都是 AppKit 对象，范围落在字符串内。
        unsafe {
            value.addAttribute_value_range(NSFontAttributeName, &font, range);
            value.addAttribute_value_range(
                NSForegroundColorAttributeName,
                &NSColor::labelColor(),
                range,
            );
            value.addAttribute_value_range(NSParagraphStyleAttributeName, &style, range);
            value.addAttribute_value_range(
                NSBaselineOffsetAttributeName,
                &NSNumber::new_f64(offset),
                range,
            );
        }
        value
    }
}

/// 两行文字（上：下行，下：上行）；`visible` 为假时移除这一项。
pub fn set(top: String, bottom: String, visible: bool) {
    #[cfg(target_os = "macos")]
    {
        // JS 引擎不一定跑在主线程：AppKit 只能在主线程碰，跨线程时派发过去。
        if objc2::MainThreadMarker::new().is_some() {
            imp::set(top, bottom, visible);
        } else {
            main_thread::run(move || imp::set(top, bottom, visible));
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (top, bottom, visible);
    }
}

/// 取走一次点击（没有点击返回 false）。
pub fn take_click() -> bool {
    #[cfg(target_os = "macos")]
    {
        imp::take_click()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// 状态栏项在屏幕上的位置，JSON `{x,y,width,height}`；不可用时为空串。
/// 读的是主线程在最近一次 `set` 时缓存的位置，任意线程都能调。
pub fn bounds() -> String {
    BOUNDS.lock().map(|cache| cache.clone()).unwrap_or_default()
}

/// 把闭包派发到主线程执行（libdispatch）。
#[cfg(target_os = "macos")]
pub(crate) mod main_thread {
    use std::ffi::c_void;

    // macOS 上 `dispatch_get_main_queue()` 是个宏（返回 `&_dispatch_main_q`），
    // 真正的符号是那个全局队列对象；直接引用它，别再找不存在的函数符号。
    unsafe extern "C" {
        static _dispatch_main_q: c_void;
        fn dispatch_async_f(
            queue: *mut c_void,
            context: *mut c_void,
            work: unsafe extern "C" fn(*mut c_void),
        );
        fn dispatch_sync_f(
            queue: *mut c_void,
            context: *mut c_void,
            work: unsafe extern "C" fn(*mut c_void),
        );
    }

    unsafe extern "C" fn trampoline<F: FnOnce()>(context: *mut c_void) {
        // SAFETY: `context` 是 `run` 里 `Box::into_raw` 的同一个 Box。
        let work = unsafe { Box::from_raw(context as *mut F) };
        work();
    }

    pub fn run<F: FnOnce() + 'static>(work: F) {
        let boxed: Box<F> = Box::new(work);
        // SAFETY: 主队列保证闭包在主线程执行一次；Box 的所有权转交给回调。
        unsafe {
            let queue = &_dispatch_main_q as *const c_void as *mut c_void;
            dispatch_async_f(
                queue,
                Box::into_raw(boxed) as *mut c_void,
                trampoline::<F>,
            );
        }
    }

    /// 同步派发到主线程并等待执行完。热键唤起时用：`win.show()` 先让窗口进入
    /// 全屏 App 所在的 Space，激活必须在此之前返回，紧随其后的 `win.focus()`
    /// 才能拿到键盘焦点。
    /// 调用方必须不在主线程（否则死锁），外层已用 `MainThreadMarker` 判断。
    pub fn run_sync<F: FnOnce() + 'static>(work: F) {
        let boxed: Box<F> = Box::new(work);
        unsafe {
            let queue = &_dispatch_main_q as *const c_void as *mut c_void;
            dispatch_sync_f(
                queue,
                Box::into_raw(boxed) as *mut c_void,
                trampoline::<F>,
            );
        }
    }
}
