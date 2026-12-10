//! 弹层契约层（Layer contract）。
//!
//! 设计依据：`docs/conventions.md` §7.5 弹层铁律。
//!
//! 这一层只描述「弹什么、弹在哪、挡不挡、锁不锁焦点」，不产生任何元素；
//! 真正的绘制由 `qingqi_ui::layer::layer_host` 完成（全仓唯一的 `deferred()` 调用点）。
//!
//! # 只有一种层
//!
//! 不存在 `Modal`/`Menu`/`Sheet` 这样的「层类型」——它们在 GPUI 里没有语义差异，
//! 全都是「一块被延后绘制的面板」。差异只有四个正交的轴：
//!
//! | 轴 | 取值 |
//! | --- | --- |
//! | 定位 [`Anchor`] | `Point` / `Below` / `BelowEnd` / `Above` / `Frame(..)` |
//! | 遮罩 [`Backdrop`] | `None` / `Catcher` / `Scrim` / `Dim` |
//! | 关闭策略 | [`Layer::dismiss_on_outside`] / [`Layer::dismiss_on_escape`] |
//! | 焦点策略 | [`Layer::trap_focus`] + [`Layer::default_focus`] |
//!
//! 所谓的「弹窗种类」只是这四轴的一组预设，由 `qingqi_ui::layer::Popover` 这一个
//! 基础组件表达；`Modal`/`Sheet`/`Menu`/`Toast`/`Coachmark` 都基于它组合出来，
//! 各自只负责内部结构（标题栏 / 行高 / 按钮行 / 堆叠 / 挖洞气泡）。
//!
//! # 为什么这样切分
//!
//! GPUI 没有 z-index，只能靠 `deferred(priority)` 把某一棵子树延后到所有祖先之后
//! 绘制。`deferred` 的子元素在 prepaint 阶段再次调用 `defer_draw` 会 panic
//! （gpui `window.rs:2182` `cannot call defer_draw during deferred drawing`），
//! 所以**层不能嵌套**：所有层必须在同一个宿主里平铺，**按 push 顺序从下到上**。
//!
//! 这也是「不能按种类分优先级区间」的原因：弹窗里开出的菜单、模态引导里的参数浮层，
//! 都要求低层盖住高层。声明顺序是唯一既可靠又可推演的规则。

use std::rc::Rc;

use gpui::{AnyElement, App, Bounds, FocusHandle, Pixels, Point, SharedString, Window};

/// 通知层的绝对优先级：恒在所有 `LayerScope` 的层之上。
///
/// 通知不参与视图的 `LayerScope`（它是跨帧的全局状态，见 `qingqi_ui::layer::toast`），
/// 所以需要一个与声明序无关的固定高位。
pub const TOAST_PRIORITY: usize = 1_000_000;

/// 弹层挂靠的位置。
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Anchor {
    /// 鼠标位置（右键菜单、下拉）。左上角对齐该点。
    Point(Point<Pixels>),
    /// 元素正下方 6px，左对齐（下拉、popover）。
    Below(Bounds<Pixels>),
    /// 元素正下方 6px，右对齐（右栏溢出菜单）。
    BelowEnd(Bounds<Pixels>),
    /// 元素正上方 6px，左对齐（底部工具栏向上弹）。
    Above(Bounds<Pixels>),
    /// 整窗对齐（模态、抽屉、引导、通知）。不做锚点计算。
    Frame(FrameAlign),
}

impl Anchor {
    /// 锚点相对内容的偏移量（`Below` 系留出 6px 间隙）。
    pub const ANCHOR_GAP: f32 = 6.0;
}

/// 整窗对齐方式。面板自己决定宽高，这里只决定贴哪条边。
///
/// 之所以必须保留这一支：`anchored()` 只能贴四个 Corner 并自动夹在窗口内，
/// **做不到居中**（内容尺寸要到 prepaint 才知道）。居中/贴边只能走 flex frame。
/// 这不是「种类」，是 GPUI 的能力边界。
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FrameAlign {
    /// 居中（模态）。
    Center,
    /// 贴右、纵向铺满（右侧抽屉）。
    Right,
    /// 贴左、纵向铺满（左侧抽屉）。
    Left,
    /// 贴底、横向铺满（底部抽屉）。
    Bottom,
    /// 右上角（通知）。
    TopRight,
    /// 铺满整窗（引导层）。
    Full,
}

/// 遮罩形态。**禁止**在插件里自建遮罩（不允许 `hsla(0,0,0,*)`、`inset_0().bg(surface)`）。
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Backdrop {
    /// 无遮罩（Toast）。
    None,
    /// 透明点击捕获层：接一次点击用于关闭，不改变画面。
    Catcher,
    /// 半透明遮罩（抽屉），比 `Dim` 浅。
    Scrim,
    /// 标准遮罩（模态），取 `token.overlay`。
    Dim,
}

/// 层的关闭回调（点遮罩 / Esc / `⌘.`）。
pub type DismissHandler = Rc<dyn Fn(&mut Window, &mut App)>;
/// 层的面板构造器。**只在这个层被绘制时调用一次。**
pub type LayerBuilder = Box<dyn FnOnce(&mut Window, &mut App) -> AnyElement>;

/// 一层弹层。
///
/// 通常不直接构造：用 `qingqi_ui::layer::Popover`（基础弹窗）或其组合
/// `Modal` / `Sheet` / `Menu` / `Toast` / `Coachmark`，再用 `.into()` 转成本类型。
pub struct Layer {
    pub id: SharedString,
    pub anchor: Anchor,
    pub backdrop: Backdrop,
    /// 点击遮罩（或层外）是否关闭。
    pub dismiss_on_outside: bool,
    /// Esc 是否关闭本层。
    pub dismiss_on_escape: bool,
    /// 是否把焦点锁在本层内（Tab 循环）。
    pub trap_focus: bool,
    /// 打开后立刻聚焦的元素。
    pub default_focus: Option<FocusHandle>,
    /// 关闭回调：点遮罩、Esc、`⌘.` 都会走这里，由视图负责改状态 + notify。
    pub on_dismiss: Option<DismissHandler>,
    /// 产出面板内容的构造器。
    pub build: LayerBuilder,
}

impl Layer {
    /// 中性默认：无遮罩、点外部关闭、Esc 关闭、不锁焦点。
    ///
    /// 「模态」不是默认值，必须显式声明——否则一个忘了配置的层会悄悄吃掉整窗点击。
    pub fn new(
        id: impl Into<SharedString>,
        anchor: Anchor,
        build: impl FnOnce(&mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            anchor,
            backdrop: Backdrop::None,
            dismiss_on_outside: true,
            dismiss_on_escape: true,
            trap_focus: false,
            default_focus: None,
            on_dismiss: None,
            build: Box::new(build),
        }
    }

    pub fn backdrop(mut self, backdrop: Backdrop) -> Self {
        self.backdrop = backdrop;
        self
    }

    pub fn dismiss_on_outside(mut self, yes: bool) -> Self {
        self.dismiss_on_outside = yes;
        self
    }

    pub fn dismiss_on_escape(mut self, yes: bool) -> Self {
        self.dismiss_on_escape = yes;
        self
    }

    pub fn trap_focus(mut self, yes: bool) -> Self {
        self.trap_focus = yes;
        self
    }

    pub fn default_focus(mut self, handle: &FocusHandle) -> Self {
        self.default_focus = Some(handle.clone());
        self
    }

    pub fn on_dismiss(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_dismiss = Some(Rc::new(f));
        self
    }

    /// 触发关闭回调（若有）。
    pub fn dismiss(&self, window: &mut Window, cx: &mut App) {
        if let Some(f) = &self.on_dismiss {
            f(window, cx);
        }
    }
}

/// 一帧内声明的所有层。视图在 `layers()` 里构造，交给窗口根的 `layer_host` 绘制。
///
/// **push 顺序即层叠顺序**：先 push 的在下面，后 push 的在上面。
#[derive(Default)]
pub struct LayerScope {
    entries: Vec<Layer>,
}

impl LayerScope {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// 追加一层，压在已有层之上。
    pub fn push(&mut self, layer: Layer) {
        self.entries.push(layer);
    }

    pub fn into_entries(self) -> Vec<Layer> {
        self.entries
    }
}

impl From<Vec<Layer>> for LayerScope {
    fn from(entries: Vec<Layer>) -> Self {
        Self { entries }
    }
}

/// 视图侧的开合栈：只存「开了哪几层 + 焦点从哪来」，不持有元素、不碰全局状态。
///
/// 用法：
/// ```ignore
/// // 打开（有点击回调里的 &mut Window）
/// self.layers.open(QlLayer::DeleteConfirm, Some(&confirm_focus), window, cx);
/// // 打开（只有 &mut App，比如 on_input_changed）→ 下一帧 render 顶部 apply_pending
/// self.layers.open_deferred(QlLayer::DeleteConfirm, None);
/// // Esc：关掉最上层
/// self.layers.close_top(window);
/// ```
pub struct LayerStack<L: Copy + Eq + 'static> {
    stack: Vec<OpenLayer<L>>,
    pending: Option<(L, Option<FocusHandle>)>,
}

struct OpenLayer<L> {
    layer: L,
    focus_on_open: Option<FocusHandle>,
    focus_before: Option<FocusHandle>,
}

impl<L: Copy + Eq + 'static> Default for LayerStack<L> {
    fn default() -> Self {
        Self::new()
    }
}

impl<L: Copy + Eq + 'static> LayerStack<L> {
    pub fn new() -> Self {
        Self {
            stack: Vec::new(),
            pending: None,
        }
    }

    /// 打开一层，并记录焦点：优先聚焦 `focus`，关闭时归还给打开前的焦点。
    pub fn open(&mut self, layer: L, focus: Option<&FocusHandle>, window: &mut Window, cx: &mut App) {
        if self.is_open(layer) {
            return;
        }
        let focus_before = window.focused(cx);
        self.stack.push(OpenLayer {
            layer,
            focus_on_open: focus.cloned(),
            focus_before,
        });
        if let Some(f) = focus {
            window.focus(f, cx);
        }
    }

    /// 没有 `&mut Window` 时的打开方式：下一帧 `apply_pending` 再落地。
    pub fn open_deferred(&mut self, layer: L, focus: Option<&FocusHandle>) {
        if self.is_open(layer) {
            return;
        }
        self.pending = Some((layer, focus.cloned()));
    }

    /// 在 `render` 顶部调用，把 `open_deferred` 攒下的层落地。
    pub fn apply_pending(&mut self, window: &mut Window, cx: &mut App) {
        if let Some((layer, focus)) = self.pending.take() {
            self.open(layer, focus.as_ref(), window, cx);
        }
    }

    /// 关闭指定层。若关的是栈顶，把焦点还给下一层（没有下一层则还给打开前的元素）。
    pub fn close(&mut self, layer: L, window: &mut Window, cx: &mut App) -> bool {
        let Some(pos) = self.stack.iter().rposition(|e| e.layer == layer) else {
            return false;
        };
        let entry = self.stack.remove(pos);
        if pos == self.stack.len() {
            self.restore_focus(&entry, window, cx);
        }
        true
    }

    /// 关闭最上层（Esc 的语义：只回退一层）。
    pub fn close_top(&mut self, window: &mut Window, cx: &mut App) -> Option<L> {
        let entry = self.stack.pop()?;
        self.restore_focus(&entry, window, cx);
        Some(entry.layer)
    }

    /// 焦点归还顺序：先回到"下一层打开时该聚焦的元素"，再回到"打开本层前的焦点"。
    fn restore_focus(&self, closed: &OpenLayer<L>, window: &mut Window, cx: &mut App) {
        if let Some(focus) = self
            .stack
            .last()
            .and_then(|lower| lower.focus_on_open.clone())
        {
            window.focus(&focus, cx);
            return;
        }
        if let Some(prev) = closed.focus_before.clone() {
            window.focus(&prev, cx);
        }
    }

    /// 关闭所有层（`⌘.`），返回被关掉的层，按从顶到底的顺序。
    pub fn close_all(&mut self, window: &mut Window, cx: &mut App) -> Vec<L> {
        let closed: Vec<L> = self.stack.iter().rev().map(|e| e.layer).collect();
        let bottom_focus = self.stack.first().and_then(|e| e.focus_before.clone());
        self.stack.clear();
        self.pending = None;
        if let Some(prev) = bottom_focus {
            window.focus(&prev, cx);
        }
        closed
    }

    pub fn is_open(&self, layer: L) -> bool {
        self.stack.iter().any(|e| e.layer == layer)
            || self.pending.as_ref().is_some_and(|(l, _)| *l == layer)
    }

    pub fn top(&self) -> Option<L> {
        self.stack.last().map(|e| e.layer)
    }

    pub fn depth(&self) -> usize {
        self.stack.len()
    }

    pub fn is_empty(&self) -> bool {
        self.stack.is_empty() && self.pending.is_none()
    }

    /// 从底到顶的层序列。
    pub fn order(&self) -> impl Iterator<Item = L> + '_ {
        self.stack.iter().map(|e| e.layer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::IntoElement;

    fn sample_layer(id: &'static str, anchor: Anchor) -> Layer {
        Layer::new(id, anchor, |_, _| gpui::div().into_any_element())
    }

    #[test]
    fn scope_preserves_declaration_order() {
        // 层序 = push 顺序：先声明的在下面。这是全仓唯一的层叠规则。
        let mut scope = LayerScope::new();
        assert!(scope.is_empty());

        scope.push(sample_layer("bottom", Anchor::Frame(FrameAlign::Center)));
        scope.push(sample_layer(
            "middle",
            Anchor::Point(gpui::point(gpui::px(10.0), gpui::px(20.0))),
        ));
        scope.push(sample_layer("top", Anchor::Frame(FrameAlign::Right)));

        assert_eq!(scope.len(), 3);
        let ids: Vec<_> = scope
            .into_entries()
            .into_iter()
            .map(|layer| layer.id.to_string())
            .collect();
        assert_eq!(ids, ["bottom", "middle", "top"]);
    }

    #[test]
    fn layer_defaults_are_non_modal() {
        // 模态是显式声明的结果，不是默认值：忘配置的层不能悄悄吃掉整窗点击。
        let layer = sample_layer("plain", Anchor::Frame(FrameAlign::Center));
        assert_eq!(layer.backdrop, Backdrop::None);
        assert!(!layer.trap_focus);
        assert!(layer.default_focus.is_none());
        assert!(layer.dismiss_on_outside);
        assert!(layer.dismiss_on_escape);
    }

    #[test]
    fn toast_priority_is_above_any_scope_layer() {
        // 通知走独立的固定高位，不参与 LayerScope 的声明序。
        // 一次渲染最多也就三五个层，给 4096 的余量足够，且不该被声明序追上。
        let headroom = TOAST_PRIORITY.saturating_sub(4096);
        assert!(headroom > 0, "TOAST_PRIORITY 必须显著高于任何声明序号");
    }
}
