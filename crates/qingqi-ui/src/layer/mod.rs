//! 弹层体系（Layer system）。
//!
//! ```text
//! 视图 layers() ──► LayerScope（push 顺序 = 层叠顺序）
//!                          │
//! 窗口根  ──► div().child(body).child(layer_host(scope))   ← 唯一 deferred 调用点
//!                          │
//!                          ├─ Popover（基础弹窗，唯一原语）
//!                          │    ├─ Menu      锚定 + Catcher + 焦点陷阱
//!                          │    ├─ Modal     居中 + Dim   + 焦点陷阱
//!                          │    ├─ Sheet     贴边 + Scrim + 焦点陷阱
//!                          │    ├─ Coachmark 铺满 + Dim   + 挖洞气泡
//!                          │    └─ Toast     右上 + 无遮罩（走全局中心，异步可推）
//! ```
//!
//! 规则（`docs/conventions.md` §7.5）：
//! 1. 任何浮层只能由视图的 `LayerScope` 声明，禁止在插件里自建遮罩或 `absolute` 假层。
//! 2. **只有一种层**（[`Layer`]），不存在"层种类"。新增弹窗先配 [`Popover`] 的四个轴
//!    （定位 / 遮罩 / 焦点 / 关闭），只有内部版式确实不同才写新的面板模板。
//! 3. 层不能嵌套：`deferred` 里再 `defer_draw` 会 panic。层内要开菜单，回到 `LayerScope` 平铺。
//! 4. Esc 只回退一层：视图实现 `on_escape`，窗口根只决定"让路还是关窗"。
//! 5. 遮罩只有三种：`Dim`（模态）/ `Scrim`（抽屉）/ `Catcher`（透明接点击）。

pub(crate) mod host;

mod coachmark;
mod measure;
mod menu;
mod modal;
mod popover;
mod sheet;
mod toast;
pub mod tooltip;

pub use coachmark::{CoachStep, Coachmark};
pub use measure::{MeasuredTarget, measure_once};
pub use menu::{MENU_ROW_HEIGHT, Menu, MenuItem, MenuOption, option_list};
pub use modal::{Modal, ModalIcon, confirm};
pub use popover::{Popover, Surface, popover_section};
pub use sheet::{Sheet, SheetSide};
pub use toast::{
    Toast, ToastKind, clear_notifications, has_notifications, push_notification, toast_layer,
};
pub use tooltip::{tooltip_text, tooltip_view};

/// 窗口根调用：渲染这一帧的所有弹层。
pub use host::layer_host;

use gpui::{AnyElement, App, SharedString, Window};

/// 声明一个**自定义版式**的模态层：内容自己画，定位 / 遮罩 / 焦点 / 关闭策略统一。
///
/// 标准头尾结构请直接用 [`Modal`]；这里给"头部带工具栏、正文是编辑器"这类
/// 不适合套 `Modal` 的卡片用，避免各插件再手写 `absolute` + 遮罩。
pub fn modal_panel(
    id: impl Into<SharedString>,
    build: impl FnOnce(&mut Window, &mut App) -> AnyElement + 'static,
) -> qingqi_plugin::layer::Layer {
    Popover::frame(id, FrameAlign::Center)
        .surface(Surface::Panel)
        .padding(gpui::px(0.0))
        .backdrop(Backdrop::Dim)
        .trap_focus(true)
        .content_with_window(build)
        .into()
}

// 契约类型统一从 `qingqi_ui::layer` 取，插件不必同时 import `qingqi_plugin::layer`。
pub use qingqi_plugin::layer::{
    Anchor, Backdrop, FrameAlign, Layer, LayerScope, LayerStack, TOAST_PRIORITY,
};
