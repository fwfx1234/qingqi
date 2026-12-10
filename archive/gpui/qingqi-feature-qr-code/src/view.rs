use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

use anyhow::Result;
use gpui::{
    App, AppContext, Context, Entity, Focusable, InteractiveElement, IntoElement, KeyDownEvent,
    ObjectFit, ParentElement, Render, StatefulInteractiveElement, Styled, StyledImage,
    Subscription, Window, div, hsla, img, prelude::FluentBuilder, px,
};

use crate::service::QrCodeService;
use qingqi_plugin::storage::AppPaths;
use qingqi_ui::components::button::{Button, ButtonVariant, ButtonVariants};
use qingqi_ui::components::input::{Input, InputState};
use qingqi_ui::components::theme::Theme;
use qingqi_ui::ui;

#[derive(Clone, Copy, PartialEq, Eq)]
enum StatusTone {
    Neutral,
    Success,
    Error,
}

/// 设计稿 23：生成 / 识别 双 Tab。
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum QrMode {
    Generate,
    Scan,
}

/// 识别成功结果（结构化展示：类型徽章 + 内容 + 元信息）。
#[derive(Clone)]
pub struct ScanSuccess {
    pub content: String,
    /// 类型徽章文案：「网址」/「文本」
    pub kind: &'static str,
    /// 识别耗时（秒，展示 0.18 s 风格）
    pub seconds: f64,
    pub width: u32,
    pub height: u32,
}

pub struct QrView {
    input: Option<Entity<InputState>>,
    service: QrCodeService,
    qr_matrix: Vec<bool>,
    qr_size: usize,
    message: String,
    tone: StatusTone,
    scanned_image_path: Option<PathBuf>,
    pending_action: Arc<Mutex<Vec<QrBackgroundResult>>>,
    input_snapshot: String,
    preview_generation: u64,
    subscriptions: Vec<Subscription>,
    mode: QrMode,
    scan_running: bool,
    scan_result: Option<std::result::Result<ScanSuccess, String>>,
}

enum QrBackgroundResult {
    Preview {
        generation: u64,
        result: std::result::Result<crate::service::QrMatrix, String>,
    },
    Save {
        result: std::result::Result<PathBuf, String>,
    },
    Scan(std::result::Result<ScanSuccess, String>),
    RecordCopy {
        success_message: String,
        result: std::result::Result<(), String>,
    },
}

impl QrView {
    pub fn new(paths: AppPaths) -> Result<Self> {
        let service = QrCodeService::new(paths)?;
        Ok(Self {
            input: None,
            service,
            qr_matrix: Vec::new(),
            qr_size: 0,
            message: String::from("输入文本后点击生成"),
            tone: StatusTone::Neutral,
            scanned_image_path: None,
            pending_action: Arc::new(Mutex::new(Vec::new())),
            input_snapshot: String::new(),
            preview_generation: 0,
            subscriptions: Vec::new(),
            mode: QrMode::Generate,
            scan_running: false,
            scan_result: None,
        })
    }

    pub fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.input.is_none() {
            let input = cx.new(|cx| {
                InputState::new(window, cx)
                    .placeholder("输入文本或粘贴图片...")
                    .multi_line(true)
            });
            // 自动聚焦输入框，确保 dispatch path 包含本视图，
            // 从而使 capture_key_down 能响应 Cmd+V 粘贴图片
            window.focus(&input.read(cx).focus_handle(cx));
            self.input = Some(input);
        }
        self.observe_input(cx);
    }

    fn observe_input(&mut self, cx: &mut Context<Self>) {
        if !self.subscriptions.is_empty() {
            return;
        }
        let Some(input) = self.input.clone() else {
            return;
        };
        let subscription = cx.observe(&input, |this, _, cx| {
            this.sync_from_input(cx);
        });
        self.subscriptions.push(subscription);
    }

    fn input_text(&self, cx: &App) -> String {
        self.input
            .as_ref()
            .map(|i| i.read(cx).value().to_string())
            .unwrap_or_default()
    }

    pub fn set_input_text(&mut self, text: impl Into<String>, cx: &mut Context<Self>) {
        let text = text.into();
        self.input_snapshot = text.clone();
        if let Some(input) = self.input.as_ref() {
            input.update(cx, |input, cx| input.reset_value(text, cx));
        }
    }

    fn sync_from_input(&mut self, cx: &mut Context<Self>) {
        let text = self.input_text(cx);
        if text == self.input_snapshot {
            return;
        }

        self.input_snapshot = text.clone();
        self.scanned_image_path = None;
        if text.trim().is_empty() {
            self.invalidate_preview();
            self.qr_matrix.clear();
            self.qr_size = 0;
            self.message = "输入文本后生成二维码".into();
            self.tone = StatusTone::Neutral;
            cx.notify();
            return;
        }

        self.generate_from_text(&text, cx);
    }

    pub fn set_launch_input(&mut self, text: &str, cx: &mut Context<Self>) {
        self.set_input_text(text, cx);
        if !text.trim().is_empty() {
            self.generate_from_text(text, cx);
        }
    }

    pub fn generate_from_text(&mut self, text: &str, cx: &mut Context<Self>) {
        self.input_snapshot = text.to_string();
        let generation = self.next_preview_generation();
        let trimmed = text.trim();
        if trimmed.is_empty() {
            self.qr_matrix.clear();
            self.qr_size = 0;
            self.scanned_image_path = None;
            self.message = "请先输入文本".into();
            self.tone = StatusTone::Error;
            cx.notify();
            return;
        }
        self.scanned_image_path = None;
        let service = self.service.clone();
        let text = trimmed.to_string();
        self.message = "正在生成...".into();
        self.tone = StatusTone::Neutral;
        let pending = Arc::clone(&self.pending_action);
        cx.spawn(async move |this, cx| {
            let r = cx
                .background_executor()
                .spawn(async move { service.preview(&text).map_err(|e| e.to_string()) })
                .await;
            if let Ok(mut s) = pending.lock() {
                s.push(QrBackgroundResult::Preview {
                    generation,
                    result: r,
                });
            }
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
        cx.notify();
    }

    pub fn save_current(&mut self, cx: &mut Context<Self>) {
        let text = self.input_text(cx);
        if text.trim().is_empty() {
            self.message = "无可保存内容".into();
            self.tone = StatusTone::Error;
            return;
        }
        let dir = match qingqi_platform::shell::choose_directory("选择保存位置") {
            Ok(Some(p)) => p,
            Ok(None) => {
                self.message = "已取消".into();
                return;
            }
            Err(e) => {
                self.message = format!("{e}");
                self.tone = StatusTone::Error;
                return;
            }
        };
        let service = self.service.clone();
        let pending = Arc::clone(&self.pending_action);
        let save_text = text.clone();
        self.message = "正在保存...".into();
        self.tone = StatusTone::Neutral;
        cx.spawn(async move |this, cx| {
            let r = cx
                .background_executor()
                .spawn(async move {
                    service
                        .save_to_dir(&save_text, &dir)
                        .map_err(|e| e.to_string())
                })
                .await;
            if let Ok(mut s) = pending.lock() {
                s.push(QrBackgroundResult::Save { result: r });
            }
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
    }

    pub fn copy_current(&mut self, cx: &mut Context<Self>) {
        let text = self.input_text(cx);
        if text.trim().is_empty() {
            self.message = "无可复制内容".into();
            self.tone = StatusTone::Error;
            return;
        }
        cx.write_to_clipboard(gpui::ClipboardItem::new_string(text.clone()));
        self.message = "已复制".into();
        self.tone = StatusTone::Success;
        self.record_copy(text, cx);
    }

    pub fn fill_from_clipboard(&mut self, cx: &mut Context<Self>) {
        if let Some(image) = qingqi_platform::clipboard::read_image(cx) {
            self.scan_clipboard_image(image, cx);
            return;
        }

        let text = qingqi_platform::clipboard::read_text(cx).unwrap_or_default();
        if text.trim().is_empty() {
            self.message = "剪贴板无可用内容".into();
            self.tone = StatusTone::Error;
            return;
        }
        self.set_input_text(text.clone(), cx);
        self.generate_from_text(&text, cx);
    }

    fn scan_clipboard_image(
        &mut self,
        image: qingqi_platform::clipboard::ClipboardImage,
        cx: &mut Context<Self>,
    ) {
        self.invalidate_preview();
        let service = self.service.clone();
        let pending = Arc::clone(&self.pending_action);
        self.message = "正在识别...".into();
        self.tone = StatusTone::Neutral;
        self.scan_running = true;
        self.scan_result = None;
        cx.spawn(async move |this, cx| {
            let started = std::time::Instant::now();
            let r = cx
                .background_executor()
                .spawn(async move {
                    let tmp = std::env::temp_dir().join(format!(
                        "qr_{}_{}.{}",
                        std::process::id(),
                        image.id,
                        qingqi_platform::clipboard::image_format_extension(image.format)
                    ));
                    std::fs::write(&tmp, &image.bytes).map_err(|e| format!("{e}"))?;
                    let text = service.scan_image(&tmp).map_err(|e| format!("{e}"))?;
                    let (width, height) = image::image_dimensions(&tmp).unwrap_or((0, 0));
                    Ok(build_scan_success(
                        text,
                        started.elapsed().as_secs_f64(),
                        width,
                        height,
                    ))
                })
                .await;
            if let Ok(mut s) = pending.lock() {
                s.push(QrBackgroundResult::Scan(r));
            }
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
        cx.notify();
    }

    pub fn choose_scan_image(&mut self, cx: &mut Context<Self>) {
        self.invalidate_preview();
        cx.spawn(async move |this, cx| {
            let result = rfd::AsyncFileDialog::new()
                .set_title("选择二维码图片")
                .pick_file()
                .await
                .map(|file| file.path().to_path_buf());
            let _ = this.update(cx, |view, cx| {
                view.handle_scan_image_selection(Ok(result), cx);
            });
        })
        .detach();
        cx.notify();
    }

    fn handle_scan_image_selection(
        &mut self,
        result: anyhow::Result<Option<PathBuf>>,
        cx: &mut Context<Self>,
    ) {
        let path = match result {
            Ok(Some(path)) => path,
            Ok(None) => {
                self.message = "已取消".into();
                self.tone = StatusTone::Neutral;
                cx.notify();
                return;
            }
            Err(error) => {
                self.message = format!("{error}");
                self.tone = StatusTone::Error;
                cx.notify();
                return;
            }
        };
        let service = self.service.clone();
        let pending = Arc::clone(&self.pending_action);
        self.message = "正在识别...".into();
        self.tone = StatusTone::Neutral;
        self.scan_running = true;
        self.scan_result = None;
        cx.spawn(async move |this, cx| {
            let scan_path = path.clone();
            let started = std::time::Instant::now();
            let r = cx
                .background_executor()
                .spawn(async move {
                    let text = service
                        .scan_image(&scan_path)
                        .map_err(|error| format!("{error}"))?;
                    // 读取图片尺寸用于元信息行（读取失败不影响识别结果）。
                    let (width, height) = image::image_dimensions(&scan_path).unwrap_or((0, 0));
                    Ok(build_scan_success(
                        text,
                        started.elapsed().as_secs_f64(),
                        width,
                        height,
                    ))
                })
                .await;
            if let Ok(mut s) = pending.lock() {
                s.push(QrBackgroundResult::Scan(r));
            }
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
    }

    pub fn clear_input(&mut self, cx: &mut Context<Self>) {
        self.input_snapshot.clear();
        if let Some(i) = self.input.as_ref() {
            i.update(cx, |i, cx| i.reset_value("", cx));
        }
        self.invalidate_preview();
        self.qr_matrix.clear();
        self.qr_size = 0;
        self.scanned_image_path = None;
        self.message = "已清空".into();
        self.tone = StatusTone::Neutral;
    }

    fn record_copy(&mut self, text: String, cx: &mut Context<Self>) {
        let service = self.service.clone();
        let pending = Arc::clone(&self.pending_action);
        cx.spawn(async move |this, cx| {
            let r = cx
                .background_executor()
                .spawn(async move {
                    service
                        .record_copy(&text)
                        .map(|_| ())
                        .map_err(|e| e.to_string())
                })
                .await;
            if let Ok(mut s) = pending.lock() {
                s.push(QrBackgroundResult::RecordCopy {
                    success_message: "已复制".into(),
                    result: r,
                });
            }
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
    }

    fn collect_pending(&mut self) {
        let actions = self
            .pending_action
            .lock()
            .map(|mut s| std::mem::take(&mut *s))
            .unwrap_or_default();

        for action in actions {
            match action {
                QrBackgroundResult::Preview { generation, result } => {
                    if generation != self.preview_generation {
                        continue;
                    }
                    match result {
                        Ok(m) => {
                            self.qr_size = m.size;
                            self.qr_matrix = m.cells;
                            self.message = format!("已生成 ({}x{})", m.size, m.size);
                            self.tone = StatusTone::Success;
                        }
                        Err(e) => {
                            self.qr_matrix.clear();
                            self.qr_size = 0;
                            self.message = e;
                            self.tone = StatusTone::Error;
                        }
                    }
                }
                QrBackgroundResult::Save { result } => match result {
                    Ok(p) => {
                        self.message = format!("已保存: {}", p.display());
                        self.tone = StatusTone::Success;
                    }
                    Err(e) => {
                        self.message = e;
                        self.tone = StatusTone::Error;
                    }
                },
                QrBackgroundResult::Scan(r) => {
                    self.scan_running = false;
                    match r {
                        Ok(success) => {
                            self.scan_result = Some(Ok(success));
                            self.message = "识别完成".into();
                            self.tone = StatusTone::Success;
                        }
                        Err(e) => {
                            self.scan_result = Some(Err(e.clone()));
                            self.message = e;
                            self.tone = StatusTone::Error;
                        }
                    }
                }
                QrBackgroundResult::RecordCopy {
                    success_message,
                    result,
                } => match result {
                    Ok(()) => {
                        self.message = success_message;
                        self.tone = StatusTone::Success;
                    }
                    Err(e) => {
                        self.message = e;
                        self.tone = StatusTone::Error;
                    }
                },
            }
        }
    }

    fn next_preview_generation(&mut self) -> u64 {
        self.preview_generation = self.preview_generation.wrapping_add(1);
        self.preview_generation
    }

    fn invalidate_preview(&mut self) {
        self.preview_generation = self.preview_generation.wrapping_add(1);
    }

    fn handle_key_down(
        &mut self,
        event: &KeyDownEvent,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let modifiers = event.keystroke.modifiers;
        let primary = modifiers.platform || modifiers.control;
        let key = event.keystroke.key.to_ascii_lowercase();
        // 识别态快捷键（设计稿 23）：⌘C 复制 / ⌘O 打开 / ⌘S 另存图片。
        if self.mode == QrMode::Scan && primary {
            match key.as_str() {
                "c" => {
                    self.copy_scan_content(cx);
                    cx.stop_propagation();
                    return;
                }
                "o" => {
                    self.open_scan_content(cx);
                    cx.stop_propagation();
                    return;
                }
                "s" => {
                    self.save_current(cx);
                    cx.stop_propagation();
                    return;
                }
                _ => {}
            }
        }
        if !primary || !key.eq_ignore_ascii_case("v") {
            return;
        }

        if let Some(image) = qingqi_platform::clipboard::read_image(cx) {
            self.mode = QrMode::Scan;
            self.scan_clipboard_image(image, cx);
            cx.stop_propagation();
        }
    }

    /// 设计稿 23：切换 生成 / 识别 Tab。
    pub fn set_mode(&mut self, mode: QrMode, cx: &mut Context<Self>) {
        if self.mode == mode {
            return;
        }
        self.mode = mode;
        cx.notify();
    }

    fn scan_content(&self) -> Option<&str> {
        self.scan_result
            .as_ref()
            .and_then(|r| r.as_ref().ok())
            .map(|s| s.content.as_str())
    }

    /// 识别结果复制：写回剪贴板 + 记录历史。
    pub fn copy_scan_content(&mut self, cx: &mut Context<Self>) {
        let Some(content) = self.scan_content().map(str::to_string) else {
            return;
        };
        qingqi_platform::clipboard::write_text(cx, content.clone());
        self.message = "已复制".into();
        self.tone = StatusTone::Success;
        self.record_copy(content, cx);
        cx.notify();
    }

    /// 识别结果是网址时打开链接。
    pub fn open_scan_content(&mut self, cx: &mut Context<Self>) {
        let Some(content) = self.scan_content() else {
            return;
        };
        if content.starts_with("http://") || content.starts_with("https://") {
            let url = content.to_string();
            cx.open_url(&url);
            self.message = "已打开链接".into();
            self.tone = StatusTone::Success;
            cx.notify();
        } else {
            self.message = "不是可打开的链接".into();
            self.tone = StatusTone::Neutral;
            cx.notify();
        }
    }

    pub fn clear_view_state(&mut self) {
        self.input_snapshot.clear();
        self.invalidate_preview();
        self.qr_matrix.clear();
        self.qr_size = 0;
        self.scanned_image_path = None;
        self.scan_running = false;
        self.scan_result = None;
        self.message = "输入文本后点击生成".into();
        self.tone = StatusTone::Neutral;
    }
}

/// 类型徽章：http(s) → 网址，其余 → 文本。
fn build_scan_success(content: String, seconds: f64, width: u32, height: u32) -> ScanSuccess {
    let lower = content.trim_start().to_ascii_lowercase();
    let kind = if lower.starts_with("http://") || lower.starts_with("https://") {
        "网址"
    } else {
        "文本"
    };
    ScanSuccess {
        content,
        kind,
        seconds,
        width,
        height,
    }
}

impl Render for QrView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.collect_pending();
        self.ensure_inputs(window, cx);

        let entity = cx.entity();
        let t = Theme::global(cx);
        let input = self.input.clone().expect("qr input missing");
        let qr_matrix = self.qr_matrix.clone();
        let qr_size = self.qr_size;
        let message = self.message.clone();
        let scanned = self.scanned_image_path.clone();
        let generated = !qr_matrix.is_empty() && qr_size > 0;
        let mode = self.mode;
        let scan_result = self.scan_result.clone();
        let scan_running = self.scan_running;

        // 设计稿 23：顶部「生成 / 识别」双 Tab；生成态沿用 12 的左右分栏，
        // 识别态 = 左拖入区 + 右识别结果卡；底部状态栏随形态切换。
        ui::plugin_surface(cx).child(
            div()
                .size_full()
                .capture_key_down(cx.listener(Self::handle_key_down))
                .flex()
                .flex_col()
                // ── Tab 栏：生成 / 识别 ─────────────────────────────
                .child({
                    let e_tab = entity.clone();
                    div()
                        .h(px(40.0))
                        .flex_none()
                        .w_full()
                        .px(px(20.0))
                        .border_b_1()
                        .border_color(t.border)
                        .flex()
                        .items_center()
                        .gap(px(24.0))
                        .child(mode_tab("qr-tab-generate", "生成", QrMode::Generate, mode, cx, {
                            let e = e_tab.clone();
                            move |m, cx| {
                                e.update(cx, |t, cx| t.set_mode(m, cx));
                            }
                        }))
                        .child(mode_tab("qr-tab-scan", "识别", QrMode::Scan, mode, cx, {
                            let e = e_tab.clone();
                            move |m, cx| {
                                e.update(cx, |t, cx| t.set_mode(m, cx));
                            }
                        }))
                })
                .when(mode == QrMode::Generate, |page| {
                    page
                    // ── 内容区：左右分栏 ────────────────────────────
                    .child(
                        div()
                            .flex_1()
                            .min_h(px(0.0))
                            .flex()
                            .min_w(px(0.0))
                            // 左栏：输入
                            .child(
                                div()
                                    .w(px(420.0))
                                    .flex_none()
                                    .h_full()
                                    .flex()
                                    .flex_col()
                                    .px(px(20.0))
                                    .pt(px(14.0))
                                    .pb(px(10.0))
                                    .border_r_1()
                                    .border_color(t.border)
                                    .child(
                                        div()
                                            .text_size(px(12.0))
                                            .font_weight(gpui::FontWeight::MEDIUM)
                                            .text_color(t.foreground)
                                            .child("内容"),
                                    )
                                    .child(
                                        div()
                                            .mt(px(8.0))
                                            .flex_1()
                                            .min_h(px(80.0))
                                            .rounded(px(8.0))
                                            .bg(t.surface)
                                            .border_1()
                                            .border_color(t.border)
                                            .overflow_hidden()
                                            .child(qr_input(input)),
                                    )
                                    .child(
                                        div()
                                            .mt(px(8.0))
                                            .text_size(px(11.0))
                                            .text_color(t.accent)
                                            .child("支持文本 · URL · WiFi · 名片，粘贴图片可自动识别"),
                                    )
                                    .child(
                                        // 参数行：纠错 / 尺寸 / 边距（展示默认值）
                                        div()
                                            .mt(px(10.0))
                                            .flex()
                                            .gap(px(8.0))
                                            .child(param_box("纠错", "M", cx))
                                            .child(param_box("尺寸", "320", cx))
                                            .child(param_box("边距", "4", cx)),
                                    ),
                            )
                            // 右栏：预览
                            .child(
                                div()
                                    .flex_1()
                                    .min_w(px(0.0))
                                    .h_full()
                                    .flex()
                                    .flex_col()
                                    .items_center()
                                    .justify_center()
                                    .gap(px(10.0))
                                    .child(preview_panel(qr_matrix, qr_size, scanned, cx))
                                    .child(
                                        div()
                                            .text_size(px(11.0))
                                            .text_color(ui::text_secondary(cx))
                                            .child(if generated {
                                                format!("已生成 · {} × {} · 纠错 M", qr_size, qr_size)
                                            } else {
                                                message.clone()
                                            }),
                                    )
                                    .child(
                                        div()
                                            .flex()
                                            .items_center()
                                            .gap(px(14.0))
                                            .text_size(px(12.0))
                                            .child(
                                                div()
                                                    .text_color(t.accent)
                                                    .hover(|s| s.cursor_pointer().opacity(0.75))
                                                    .on_mouse_down(gpui::MouseButton::Left, {
                                                        let e = entity.clone();
                                                        move |_, _, cx| {
                                                            e.update(cx, |t, cx| {
                                                                t.copy_current(cx);
                                                                cx.notify();
                                                            });
                                                        }
                                                    })
                                                    .child("复制"),
                                            )
                                            .child(
                                                div()
                                                    .text_color(t.accent)
                                                    .hover(|s| s.cursor_pointer().opacity(0.75))
                                                    .on_mouse_down(gpui::MouseButton::Left, {
                                                        let e = entity.clone();
                                                        move |_, _, cx| {
                                                            e.update(cx, |t, cx| {
                                                                t.save_current(cx);
                                                                cx.notify();
                                                            });
                                                        }
                                                    })
                                                    .child("另存为"),
                                            ),
                                    ),
                            ),
                    )
                    // ── 底部操作行 ──────────────────────────────────
                    .child(
                        div()
                            .h(px(56.0))
                            .flex_none()
                            .w_full()
                            .px(px(20.0))
                            .border_t_1()
                            .border_color(t.border)
                            .flex()
                            .items_center()
                            .gap(px(14.0))
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(t.accent)
                                    .hover(|s| s.cursor_pointer().opacity(0.75))
                                    .on_mouse_down(gpui::MouseButton::Left, {
                                        let e = entity.clone();
                                        move |_, _, cx| {
                                            e.update(cx, |t, cx| {
                                                t.fill_from_clipboard(cx);
                                                cx.notify();
                                            });
                                        }
                                    })
                                    .child("粘贴"),
                            )
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(t.foreground)
                                    .hover(|s| s.cursor_pointer().opacity(0.75))
                                    .on_mouse_down(gpui::MouseButton::Left, {
                                        let e = entity.clone();
                                        move |_, _, cx| {
                                            e.update(cx, |t, cx| {
                                                t.choose_scan_image(cx);
                                                cx.notify();
                                            });
                                        }
                                    })
                                    .child("选择图片"),
                            )
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(ui::text_tertiary(cx))
                                    .hover(|s| s.cursor_pointer().opacity(0.75))
                                    .on_mouse_down(gpui::MouseButton::Left, {
                                        let e = entity.clone();
                                        move |_, _, cx| {
                                            e.update(cx, |t, cx| {
                                                t.clear_input(cx);
                                                cx.notify();
                                            });
                                        }
                                    })
                                    .child("清空"),
                            )
                            .child(div().flex_1())
                            .child(
                                Button::new("qr-generate")
                                    .label("生成")
                                    .with_variant(ButtonVariant::Primary)
                                    .on_click({
                                        let e = entity.clone();
                                        move |_, _, cx| {
                                            e.update(cx, |t, cx| {
                                                let text = t.input_text(cx);
                                                t.generate_from_text(&text, cx);
                                                cx.notify();
                                            });
                                        }
                                    }),
                            ),
                    )
                })
                .when(mode == QrMode::Scan, |page| {
                    page
                    // ── 识别态：左拖入区 + 右结果卡 ─────────────────
                    .child(
                        div()
                            .flex_1()
                            .min_h(px(0.0))
                            .flex()
                            .min_w(px(0.0))
                            .gap(px(16.0))
                            .px(px(20.0))
                            .py(px(16.0))
                            // 左：拖入区（点击选图 / ⌘V 粘截图）
                            .child(
                                div()
                                    .id("qr-scan-dropzone")
                                    .w(px(420.0))
                                    .flex_none()
                                    .h_full()
                                    .rounded(px(10.0))
                                    .bg(t.sidebar)
                                    .border_1()
                                    .border_color(t.border)
                                    .flex()
                                    .flex_col()
                                    .items_center()
                                    .justify_center()
                                    .gap(px(8.0))
                                    .cursor_pointer()
                                    .hover(|s| s.border_color(t.border_strong))
                                    .on_mouse_down(gpui::MouseButton::Left, {
                                        let e = entity.clone();
                                        move |_, _, cx| {
                                            e.update(cx, |t, cx| {
                                                t.choose_scan_image(cx);
                                                cx.notify();
                                            });
                                        }
                                    })
                                    .child(
                                        div()
                                            .size(px(40.0))
                                            .rounded(px(10.0))
                                            .border_1()
                                            .border_color(t.border_strong)
                                            .flex()
                                            .items_center()
                                            .justify_center()
                                            .text_size(px(14.0))
                                            .text_color(t.foreground_placeholder)
                                            .child("—"),
                                    )
                                    .child(
                                        div()
                                            .text_size(px(13.0))
                                            .font_weight(gpui::FontWeight::MEDIUM)
                                            .text_color(t.foreground)
                                            .child("拖入图片，或 ⌘V 粘截图"),
                                    )
                                    .child(
                                        div()
                                            .text_size(px(11.0))
                                            .text_color(t.foreground_placeholder)
                                            .child("PNG / JPG / 截图均可"),
                                    )
                                    .child(
                                        div()
                                            .mt(px(18.0))
                                            .text_size(px(11.0))
                                            .text_color(t.foreground_placeholder)
                                            .child("识别在本机完成，不上传"),
                                    ),
                            )
                            // 右：识别结果卡
                            .child(
                                div()
                                    .flex_1()
                                    .min_w(px(0.0))
                                    .h_full()
                                    .rounded(px(10.0))
                                    .bg(t.surface)
                                    .border_1()
                                    .border_color(t.border)
                                    .p(px(16.0))
                                    .flex()
                                    .flex_col()
                                    .child(match &scan_result {
                                        Some(Ok(success)) => {
                                            let content = success.content.clone();
                                            let kind = success.kind;
                                            let is_url = kind == "网址";
                                            div()
                                                .flex()
                                                .flex_col()
                                                .gap(px(10.0))
                                                .child(
                                                    // 类型徽章：accent_tint 底 + accent 字
                                                    div()
                                                        .px(px(10.0))
                                                        .h(px(24.0))
                                                        .rounded(px(6.0))
                                                        .bg(t.accent_tint)
                                                        .flex()
                                                        .items_center()
                                                        .justify_center()
                                                        .text_size(px(12.0))
                                                        .text_color(t.accent)
                                                        .child(kind),
                                                )
                                                .child(
                                                    div()
                                                        .text_size(px(14.0))
                                                        .font_family(ui::font_mono())
                                                        .text_color(t.foreground)
                                                        .line_height(px(20.0))
                                                        .child(content.clone()),
                                                )
                                                .child(div().h(px(1.0)).w_full().bg(t.border))
                                                .child(
                                                    div()
                                                        .text_size(px(11.0))
                                                        .text_color(t.foreground_placeholder)
                                                        .child(format!(
                                                            "识别于 {} · {} × {} px",
                                                            format_seconds(success.seconds),
                                                            success.width,
                                                            success.height
                                                        )),
                                                )
                                                .child(
                                                    div()
                                                        .flex()
                                                        .gap(px(8.0))
                                                        .child(
                                                            div()
                                                                .id("qr-copy-content")
                                                                .h(px(32.0))
                                                                .px(px(14.0))
                                                                .rounded(px(6.0))
                                                                .border_1()
                                                                .border_color(t.border)
                                                                .bg(t.surface)
                                                                .flex()
                                                                .items_center()
                                                                .text_size(px(12.0))
                                                                .text_color(t.foreground)
                                                                .cursor_pointer()
                                                                .hover(|s| s.bg(t.surface_hover))
                                                                .on_click({
                                                                    let e = entity.clone();
                                                                    move |_, _, cx| {
                                                                        e.update(cx, |t, cx| {
                                                                            t.copy_scan_content(cx);
                                                                        });
                                                                    }
                                                                })
                                                                .child("复制内容"),
                                                        )
                                                        .when(is_url, |row| {
                                                            row.child(
                                                                div()
                                                                    .id("qr-open-link")
                                                                    .h(px(32.0))
                                                                    .px(px(14.0))
                                                                    .rounded(px(6.0))
                                                                    .bg(t.accent)
                                                                    .flex()
                                                                    .items_center()
                                                                    .text_size(px(12.0))
                                                                    .text_color(gpui::white())
                                                                    .cursor_pointer()
                                                                    .hover(|s| s.opacity(0.9))
                                                                    .on_click({
                                                                        let e = entity.clone();
                                                                        move |_, _, cx| {
                                                                            e.update(cx, |t, cx| {
                                                                                t.open_scan_content(cx);
                                                                            });
                                                                        }
                                                                    })
                                                                    .child("打开链接"),
                                                            )
                                                        }),
                                                )
                                                .child(
                                                    div()
                                                        .mt(px(6.0))
                                                        .text_size(px(11.0))
                                                        .text_color(t.foreground_placeholder)
                                                        .child("⌘C 复制   ⌘O 打开   ⌘S 另存图片"),
                                                )
                                                .into_any_element()
                                        }
                                        Some(Err(reason)) => div()
                                            .flex_1()
                                            .flex()
                                            .flex_col()
                                            .items_center()
                                            .justify_center()
                                            .gap(px(6.0))
                                            .child(
                                                div()
                                                    .text_size(px(13.0))
                                                    .text_color(t.danger)
                                                    .child("识别失败"),
                                            )
                                            .child(
                                                div()
                                                    .text_size(px(11.0))
                                                    .text_color(t.foreground_placeholder)
                                                    .child(reason.clone()),
                                            )
                                            .into_any_element(),
                                        None => div()
                                            .flex_1()
                                            .flex()
                                            .flex_col()
                                            .items_center()
                                            .justify_center()
                                            .gap(px(6.0))
                                            .child(
                                                div()
                                                    .text_size(px(13.0))
                                                    .text_color(if scan_running {
                                                        t.foreground
                                                    } else {
                                                        t.foreground_placeholder
                                                    })
                                                    .child(if scan_running {
                                                        "正在识别…"
                                                    } else {
                                                        "还没有识别结果"
                                                    }),
                                            )
                                            .child(
                                                div()
                                                    .text_size(px(11.0))
                                                    .text_color(t.foreground_placeholder)
                                                    .child("拖入图片或 ⌘V 粘贴截图开始"),
                                            )
                                            .into_any_element(),
                                    }),
                            ),
                    )
                    // ── 底部状态栏（设计稿 23）：左耗时 / 右「本机识别，不联网」──
                    .child(
                        div()
                            .h(px(56.0))
                            .flex_none()
                            .w_full()
                            .px(px(20.0))
                            .border_t_1()
                            .border_color(t.border)
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .text_color(match &scan_result {
                                        Some(Ok(_)) => t.accent,
                                        Some(Err(_)) => t.danger,
                                        None => t.foreground_placeholder,
                                    })
                                    .child(match &scan_result {
                                        Some(Ok(success)) => {
                                            format!("识别完成 · {} s", format_seconds(success.seconds))
                                        }
                                        Some(Err(_)) => "识别失败".to_string(),
                                        None => {
                                            if scan_running {
                                                "正在识别…".to_string()
                                            } else {
                                                String::new()
                                            }
                                        }
                                    }),
                            )
                            .child(
                                div()
                                    .text_size(px(11.0))
                                    .text_color(t.foreground_placeholder)
                                    .child("本机识别，不联网"),
                            ),
                    )
                }),
        )
    }
}

/// Tab 文字：激活 = 墨色 MEDIUM，未激活 = 三级灰；底部 2px 青瓷指示条。
#[allow(clippy::too_many_arguments)]
fn mode_tab(
    id: &'static str,
    label: &'static str,
    this_mode: QrMode,
    current: QrMode,
    cx: &App,
    on_click: impl Fn(QrMode, &mut gpui::App) + 'static,
) -> impl IntoElement {
    let t = Theme::global(cx);
    let active = this_mode == current;
    div()
        .id(id)
        .h_full()
        .flex()
        .items_center()
        .px(px(2.0))
        .relative()
        .cursor_pointer()
        .text_size(px(13.0))
        .font_weight(if active {
            gpui::FontWeight::MEDIUM
        } else {
            gpui::FontWeight::NORMAL
        })
        .text_color(if active {
            t.foreground
        } else {
            t.foreground_placeholder
        })
        .hover(|s| s.text_color(t.foreground))
        .on_mouse_down(gpui::MouseButton::Left, move |_, _, cx| {
            on_click(this_mode, cx);
        })
        .child(label)
        .when(active, |tab| {
            tab.child(
                div()
                    .absolute()
                    .left(px(0.0))
                    .right(px(0.0))
                    .bottom(px(0.0))
                    .h(px(2.0))
                    .rounded(px(1.0))
                    .bg(t.accent),
            )
        })
}

fn format_seconds(seconds: f64) -> String {
    format!("{:.2}", seconds)
}

/// 参数小框（设计稿 12）：灰 label + 墨色值。
fn param_box(label: &str, value: &str, cx: &App) -> impl IntoElement {
    let t = Theme::global(cx);
    div()
        .h(px(34.0))
        .px(px(10.0))
        .flex_1()
        .max_w(px(120.0))
        .rounded(px(8.0))
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .flex()
        .items_center()
        .gap(px(6.0))
        .child(
            div()
                .text_size(px(11.0))
                .text_color(ui::text_tertiary(cx))
                .child(label.to_string()),
        )
        .child(
            div()
                .text_size(px(12.0))
                .text_color(t.foreground)
                .child(value.to_string()),
        )
}

fn preview_panel(
    qr_matrix: Vec<bool>,
    qr_size: usize,
    scanned: Option<PathBuf>,
    cx: &App,
) -> impl IntoElement {
    let t = Theme::global(cx);
    let dark = t.mode.is_dark();
    let preview_size = 240.0;
    div().w(px(preview_size)).flex_none().child(
        div()
            .size(px(preview_size))
            .rounded(px(10.0))
            .bg(t.list)
            .border_1()
            .border_color(ui::border_light(cx))
            .flex()
            .items_center()
            .justify_center()
            .overflow_hidden()
            .child({
                if let Some(path) = scanned {
                    img(path)
                        .object_fit(ObjectFit::Contain)
                        .size_full()
                        .into_any_element()
                } else if !qr_matrix.is_empty() && qr_size > 0 {
                    let cell_size = ((preview_size - 24.0) / qr_size as f32).floor().max(2.0);
                    let total = qr_size as f32 * cell_size;
                    let dark_c = if dark {
                        hsla(0.0, 0.0, 0.92, 1.0)
                    } else {
                        hsla(0.0, 0.0, 0.0, 1.0)
                    };
                    let light_c = if dark {
                        hsla(0.0, 0.0, 0.18, 1.0)
                    } else {
                        hsla(0.0, 0.0, 1.0, 1.0)
                    };
                    div()
                        .rounded(px(8.0))
                        .bg(light_c)
                        .p(px(12.0))
                        .child(
                            div()
                                .size(px(total))
                                .flex()
                                .flex_col()
                                .children((0..qr_size).map(|row| {
                                    div().flex().children((0..qr_size).map(|col| {
                                        let filled = qr_matrix
                                            .get(row * qr_size + col)
                                            .copied()
                                            .unwrap_or(false);
                                        div().size(px(cell_size)).bg(if filled {
                                            dark_c
                                        } else {
                                            light_c
                                        })
                                    }))
                                })),
                        )
                        .into_any_element()
                } else {
                    div()
                        .text_size(px(12.0))
                        .text_color(ui::text_tertiary(cx))
                        .child("预览")
                        .into_any_element()
                }
            }),
    )
}

fn qr_input(state: Entity<InputState>) -> Input {
    Input::new(&state)
        .appearance(false)
        .bordered(false)
        .focus_bordered(false)
        .h(px(200.0))
        .text_size(px(12.0))
}
