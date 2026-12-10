//! 弹层宿主：把 `LayerScope` 画的层统一画到窗口最上层。
//!
//! **这是全仓唯一允许调用 `deferred()` / `anchored()` 的地方**（见 `docs/conventions.md` §7.5）。
//!
//! 为什么用 `deferred`：GPUI 没有 z-index，普通子元素只能覆盖在兄弟节点之上，
//! 一旦祖先有 `overflow_hidden`（插件外壳的内容区、滚动容器都有）就会被裁掉，
//! 这就是"弹层被遮挡"的根因。`deferred` 把绘制推迟到主树 paint 完成之后，
//! 此时裁剪栈已清空（gpui `window.rs:2157`），所以既不裁切、也可能盖住标题栏；
//! 同时它的 hitbox 最后入栈，`hit_test` 反向遍历（`window.rs:775`）时会先命中它，
//! 因此点击也天然落在最上层。

use gpui::{
    AnyElement, App, Edges, ElementId, InteractiveElement, IntoElement, KeyDownEvent,
    MouseButton, ParentElement, Pixels, SharedString, Styled, Window, anchored, deferred, div,
    point, px,
};
use qingqi_plugin::layer::{Anchor, Backdrop, FrameAlign, Layer, LayerScope};

use crate::{token::RADIUS_PANEL, ui};

/// 锚定浮层离窗口边缘的最小留白。
const SNAP_MARGIN: f32 = 8.0;
/// 模态内容区离窗口边缘的留白。
const MODAL_PADDING: f32 = 24.0;
/// 侧边抽屉的纵向留白。
const SHEET_PADDING: f32 = 12.0;

/// 渲染一帧的所有弹层。挂在窗口根容器的**最后**一个 child。
pub fn layer_host(scope: LayerScope, window: &mut Window, cx: &mut App) -> AnyElement {
    let mut host = div()
        .id("qingqi-layer-host")
        .absolute()
        .top_0()
        .left_0()
        .size_full();

    for (index, entry) in scope.into_entries().into_iter().enumerate() {
        let element = build_layer(entry, window, cx);
        // 层序 = push 顺序：先声明的在下面。主树无论如何都在下面。
        host = host.child(deferred(element).with_priority(index));
    }

    host.into_any_element()
}

/// 构建一层。通知层（`toast`）也复用这里，保证只有一处 `deferred` 逻辑。
pub(crate) fn build_layer(entry: Layer, window: &mut Window, cx: &mut App) -> AnyElement {
    let Layer {
        id,
        anchor,
        backdrop,
        dismiss_on_outside,
        trap_focus,
        default_focus,
        on_dismiss,
        build,
        ..
    } = entry;

    let panel = build(window, cx);
    let focus_handle = cx.focus_handle();

    let mut root = div()
        .id(ElementId::Name(id.clone()))
        .absolute()
        .top_0()
        .left_0()
        .size_full()
        // 层的根一律吃点击：既挡住下层内容，也挡住自己的 catcher。
        .occlude()
        .track_focus(&focus_handle)
        .key_context("Layer");

    if let Some(backdrop_el) =
        backdrop_element(backdrop, &id, dismiss_on_outside, on_dismiss.clone(), cx)
    {
        root = root.child(backdrop_el);
    }

    let panel = div()
        .id(ElementId::Name(format!("{id}-panel").into()))
        .occlude()
        .child(panel);
    // 层的入场：统一淡入。位移类动效（`pop_in` / `slide_in_right`）由各模板自己加，
    // 因为它们才知道自己是 shrink-wrap 面板还是整高抽屉（见 `ui::motion`）。
    let panel =
        crate::ui::motion::fade_in(panel, ElementId::Name(format!("{id}-panel-fade").into()));
    root = root.child(place(anchor, panel));

    if trap_focus {
        root = root.child(focus_trap(focus_handle, default_focus));
    }

    root.into_any_element()
}

/// 焦点陷阱：Tab / Shift+Tab 只能在层内循环。
///
/// 用 bubble 的 `on_key_down` 而不是 `capture_key_down`：capture 会抢掉编辑器
/// 内部的 Tab（缩进），bubble 只在没人消费时才轮到我们。
fn focus_trap(
    scope: gpui::FocusHandle,
    default_focus: Option<gpui::FocusHandle>,
) -> impl IntoElement {
    div()
        .id("layer-focus-trap")
        .absolute()
        .top_0()
        .left_0()
        .size_full()
        .on_key_down(
            move |event: &KeyDownEvent, window: &mut Window, cx: &mut App| {
                if event.keystroke.key != "tab" {
                    return;
                }
                if !scope.contains_focused(window, cx) {
                    if let Some(first) = &default_focus {
                        window.focus(first, cx);
                    }
                    cx.stop_propagation();
                    return;
                }
                if event.keystroke.modifiers.shift {
                    window.focus_prev(cx);
                } else {
                    window.focus_next(cx);
                }
                // 越界（跑出本层）时拉回默认焦点，保证"出不去"。
                if !scope.contains_focused(window, cx)
                    && let Some(first) = &default_focus
                {
                    window.focus(first, cx);
                }
                cx.stop_propagation();
            },
        )
}

/// 遮罩：Catcher 透明接点击，Scrim 比 Dim 浅一档，Dim 用 `token.overlay`。
fn backdrop_element(
    backdrop: Backdrop,
    layer_id: &SharedString,
    dismiss_on_outside: bool,
    on_dismiss: Option<qingqi_plugin::layer::DismissHandler>,
    cx: &App,
) -> Option<AnyElement> {
    if backdrop == Backdrop::None {
        return None;
    }

    let mut el = div()
        .id(ElementId::Name(format!("{layer_id}-backdrop").into()))
        .absolute()
        .top_0()
        .left_0()
        .size_full()
        .occlude();

    el = match backdrop {
        Backdrop::Catcher => el,
        Backdrop::Scrim => {
            let base = ui::overlay_backdrop(cx);
            el.bg(gpui::Hsla {
                a: base.a * 0.6,
                ..base
            })
        }
        Backdrop::Dim | Backdrop::None => el.bg(ui::overlay_backdrop(cx)),
    };

    if dismiss_on_outside && let Some(dismiss) = on_dismiss {
        el = el.on_mouse_down(MouseButton::Left, move |_, window, cx| {
            cx.stop_propagation();
            dismiss(window, cx);
        });
    }

    Some(el.into_any_element())
}

/// 面板摆位。整窗对齐的走 flex frame，锚定的走 `anchored`。
fn place(anchor: Anchor, panel: impl IntoElement + 'static) -> AnyElement {
    match anchor {
        Anchor::Frame(align) => frame(align, panel),
        Anchor::Point(position) => anchored_panel(panel, position, Corner::TopLeft),
        Anchor::Below(bounds) => anchored_panel(
            panel,
            point(bounds.left(), bounds.bottom() + px(Anchor::ANCHOR_GAP)),
            Corner::TopLeft,
        ),
        Anchor::BelowEnd(bounds) => anchored_panel(
            panel,
            point(bounds.right(), bounds.bottom() + px(Anchor::ANCHOR_GAP)),
            Corner::TopRight,
        ),
        Anchor::Above(bounds) => anchored_panel(
            panel,
            point(bounds.left(), bounds.top() - px(Anchor::ANCHOR_GAP)),
            Corner::BottomLeft,
        ),
    }
}

/// 锚定面板：`anchored` 会把内容夹在窗口内（`snap_to_window_with_margin`），
/// 这就是"定位跑到窗口外/被裁掉"的解药。
fn anchored_panel(
    panel: impl IntoElement + 'static,
    position: gpui::Point<Pixels>,
    corner: Corner,
) -> AnyElement {
    anchored()
        .anchor(corner)
        .position(position)
        .snap_to_window_with_margin(Edges::all(px(SNAP_MARGIN)))
        .child(panel)
        .into_any_element()
}

/// 把任意面板挂到窗口坐标的某一点（引导层气泡用）。
pub(crate) fn anchor_floating(panel: AnyElement, position: gpui::Point<Pixels>) -> AnyElement {
    anchored_panel(panel, position, Corner::TopLeft)
}

/// 整窗对齐。面板自己定宽高，这里只负责贴边。
///
/// 注意：**不要**用 `anchored` 做居中 —— 它只有四个 Corner，做不到真居中，
/// 且内容尺寸要到 prepaint 才知道。
fn frame(align: FrameAlign, panel: impl IntoElement + 'static) -> AnyElement {
    let mut el = div().absolute().top_0().left_0().size_full().flex();
    el = match align {
        FrameAlign::Center => el
            .items_center()
            .justify_center()
            .p(px(MODAL_PADDING))
            .child(panel),
        FrameAlign::Right => el
            .items_center()
            .justify_end()
            .py(px(SHEET_PADDING))
            .child(panel),
        FrameAlign::Left => el
            .items_center()
            .justify_start()
            .py(px(SHEET_PADDING))
            .child(panel),
        FrameAlign::Bottom => el
            .items_end()
            .justify_center()
            .px(px(SHEET_PADDING))
            .child(panel),
        FrameAlign::TopRight => el
            .items_start()
            .justify_end()
            .p(px(SHEET_PADDING))
            .child(panel),
        FrameAlign::Full => el.child(panel),
    };
    el.into_any_element()
}

/// 面板外壳：实底 + 面板圆角 + 边框 + 大阴影（`docs/design/README.md` §3）。
pub fn panel_surface(cx: &App) -> gpui::Div {
    let t = crate::token::tokens(cx);
    div()
        .rounded(px(RADIUS_PANEL))
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .overflow_hidden()
}

/// 菜单 / popover 的浅一档外壳（圆角 10）。
pub fn floating_surface(cx: &App) -> gpui::Div {
    let t = crate::token::tokens(cx);
    div()
        .rounded(px(crate::token::RADIUS_CARD))
        .bg(t.surface)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .overflow_hidden()
}
