use std::sync::Arc;

use gpui::{App, Window};
use serde::{Deserialize, Serialize};

use crate::{
    command::{ClipboardPayload, Command, CommandInvocation, CommandOutcome, ContextMatcher},
    events::{AppEventBus, AppEventKind},
    icon::IconRef,
    plugin_spec::{
        PluginCategory, PluginStats, PluginStatus, PluginVisualSpec, ViewMode, WindowSize,
        WindowSpec,
    },
    shortcut::ShortcutDescriptor,
    tray::{TrayHostRef, TrayItemId, TrayItemRect},
};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ListItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub icon: String,
    pub usage_key: String,
    pub enabled: bool,
}

pub type PluginListItem = ListItem;
pub type PluginId = Arc<str>;

impl ListItem {
    pub fn new(
        id: impl Into<String>,
        title: impl Into<String>,
        subtitle: impl Into<String>,
        icon: impl Into<String>,
    ) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            subtitle: subtitle.into(),
            icon: icon.into(),
            usage_key: String::new(),
            enabled: true,
        }
    }

    pub fn with_usage_key(mut self, usage_key: impl Into<String>) -> Self {
        self.usage_key = usage_key.into();
        self
    }
}

pub enum PluginView {
    Inline(Box<dyn InlineView>),
    List(Box<dyn ListView>),
    Window(Box<dyn WindowView>),
}

impl PluginView {
    pub fn mode(&self) -> ViewMode {
        match self {
            Self::Inline(_) => ViewMode::Inline,
            Self::List(_) => ViewMode::List,
            Self::Window(_) => ViewMode::Window,
        }
    }

    pub fn into_inline(self) -> anyhow::Result<Box<dyn InlineView>> {
        match self {
            Self::Inline(view) => Ok(view),
            _ => anyhow::bail!("plugin returned a non-inline view"),
        }
    }

    pub fn into_list(self) -> anyhow::Result<Box<dyn ListView>> {
        match self {
            Self::List(view) => Ok(view),
            _ => anyhow::bail!("plugin returned a non-list view"),
        }
    }

    pub fn into_window(self) -> anyhow::Result<Box<dyn WindowView>> {
        match self {
            Self::Window(view) => Ok(view),
            _ => anyhow::bail!("plugin returned a non-window view"),
        }
    }
}

/// 视图一帧的产出：内容 + 本帧要显示的所有弹层。窗口根用它组装最终元素。
pub struct PluginRender {
    pub content: gpui::AnyElement,
    pub layers: crate::layer::LayerScope,
}

impl PluginRender {
    pub fn new(content: impl gpui::IntoElement, layers: crate::layer::LayerScope) -> Self {
        Self {
            content: content.into_any_element(),
            layers,
        }
    }
}

pub trait WindowView {
    fn plugin_id(&self) -> PluginId;
    fn title(&self) -> Arc<str>;
    fn render(&mut self, window: &mut Window, cx: &mut App) -> gpui::AnyElement;

    /// 本帧要显示的弹层。
    ///
    /// 与 [`render`](Self::render) 分开是为了让已有插件零改动先跑起来；
    /// 需要弹层的插件实现它即可，内容与层共用同一份视图状态，不会出现双真相源。
    fn layers(&mut self, _window: &mut Window, _cx: &mut App) -> crate::layer::LayerScope {
        crate::layer::LayerScope::new()
    }

    fn on_reopen(&mut self, _window: &mut Window, _cx: &mut App) {}
    fn on_input_changed(&mut self, _text: &str, _cx: &mut App) {}
    fn on_close(&mut self) {}
    fn on_close_with_app(&mut self, _cx: &mut App) {
        self.on_close();
    }

    /// Esc 的语义：**只回退一层**。
    ///
    /// 返回 `true` 表示已消费（关掉了一层弹层或做了别的回退），窗口根不再处理；
    /// 返回 `false` 且 [`has_open_layer`] 为 `false` 时，窗口根才执行"关窗"。
    ///
    /// 典型实现：`self.layers.close_top(window).is_some()` + `cx.notify()`。
    fn on_escape(&mut self, _window: &mut Window, _cx: &mut App) -> bool {
        false
    }

    /// 当前是否有打开的弹层。用于 `Esc` 时判断"该让路还是该关窗"。
    fn has_open_layer(&self, _cx: &App) -> bool {
        false
    }

    /// `⌘.` / 全局"关闭所有浮层"。
    fn close_all_layers(&mut self, _window: &mut Window, _cx: &mut App) {}

    /// 是否使用统一外壳（标题栏 44 / 状态栏 26，见 `docs/design/README.md` §3）。
    ///
    /// 自己绘制标题栏的插件（如剪贴板）返回 `false`，避免出现双层标题栏。
    fn uses_shell(&self) -> bool {
        true
    }

    /// 外壳标题栏使用的图标资源路径，如 `icons/clipboard.svg`。
    fn shell_icon(&self) -> Option<&'static str> {
        None
    }

    /// 标题栏右侧操作（设置、刷新等）。
    fn shell_actions(&mut self, _window: &mut Window, _cx: &mut App) -> Vec<gpui::AnyElement> {
        Vec::new()
    }

    /// 状态栏文本：`(左侧状态, 右侧快捷键提示)`。返回 `None` 则不显示状态栏。
    fn shell_status(&self) -> Option<(String, String)> {
        None
    }
}

pub trait InlineView {
    fn plugin_id(&self) -> PluginId;
    fn title(&self) -> Arc<str>;
    fn render(&mut self, window: &mut Window, cx: &mut App) -> gpui::AnyElement;

    /// 内联形态下的弹层（内联面板同样允许弹确认框/菜单）。
    fn layers(&mut self, _window: &mut Window, _cx: &mut App) -> crate::layer::LayerScope {
        crate::layer::LayerScope::new()
    }

    fn on_input_changed(&mut self, _text: &str, _cx: &mut App) {}
    fn on_enter(&mut self, _cx: &mut App) -> bool {
        false
    }
    fn on_close(&mut self) {}

    /// 同 [`WindowView::on_escape`]：Esc 只回退一层，返回 `true` 表示已消费。
    fn on_escape(&mut self, _window: &mut Window, _cx: &mut App) -> bool {
        false
    }

    /// 当前是否有打开的弹层。
    fn has_open_layer(&self, _cx: &App) -> bool {
        false
    }

    /// 关闭所有浮层。
    fn close_all_layers(&mut self, _window: &mut Window, _cx: &mut App) {}
}

pub trait ListView {
    fn plugin_id(&self) -> PluginId;
    fn title(&self) -> Arc<str>;
    fn items(&mut self, _cx: &mut App) -> Vec<ListItem>;
    fn on_input_changed(&mut self, text: &str, cx: &mut App) -> Vec<ListItem> {
        let _ = text;
        self.items(cx)
    }
    fn on_enter(&mut self, _cx: &mut App) -> bool {
        false
    }
    fn on_list_item_selected(&mut self, _item_id: &str, _cx: &mut App) {}
    fn on_close(&mut self) {}
}

pub struct PluginCx<'a> {
    pub events: AppEventBus,
    pub app: &'a mut App,
    pub tray: Option<TrayHostRef>,
}

impl<'a> PluginCx<'a> {
    pub fn new(events: AppEventBus, app: &'a mut App) -> Self {
        Self {
            events,
            app,
            tray: None,
        }
    }

    pub fn with_tray(mut self, tray: TrayHostRef) -> Self {
        self.tray = Some(tray);
        self
    }

    pub fn tray(&self) -> Option<TrayHostRef> {
        self.tray.clone()
    }

    pub fn notify_commands_changed(&self, plugin: &PluginId) {
        self.events
            .publish(plugin.as_ref(), AppEventKind::CommandsChanged);
    }
}

pub trait Plugin {
    fn manifest(&self) -> Manifest;

    fn commands(&self, _query: &str) -> Vec<Command> {
        let manifest = self.manifest();
        vec![Command::plugin_open(
            manifest.id.as_ref(),
            manifest.name.as_ref(),
            manifest.description.as_ref(),
            manifest.keywords.iter().map(|s| s.as_ref()),
            manifest.prefixes.iter().map(|s| s.as_ref()),
            manifest.icon.as_str(),
        )]
    }

    fn open(&mut self, cx: &mut PluginCx<'_>) -> anyhow::Result<PluginView>;

    fn handle_command(
        &mut self,
        invocation: CommandInvocation,
        cx: &mut App,
    ) -> anyhow::Result<CommandOutcome> {
        let _ = invocation;
        let _ = cx;
        Ok(CommandOutcome::default())
    }

    fn shortcuts(&self) -> Vec<ShortcutDescriptor> {
        Vec::new()
    }

    fn set_shortcut(
        &mut self,
        shortcut_id: &str,
        accelerator: &str,
        enabled: bool,
    ) -> anyhow::Result<()> {
        let _ = shortcut_id;
        let _ = accelerator;
        let _ = enabled;
        Ok(())
    }

    fn start_background(&mut self, _cx: &mut PluginCx<'_>) {}

    /// 是否应该在后台自动启动（默认 true）。
    /// 平台特定插件可覆写此方法以在特定平台上禁用后台启动。
    fn should_start_background(&self) -> bool {
        true
    }

    fn clipboard_boost(&self, _payload: &ClipboardPayload) -> Option<i32> {
        None
    }

    fn shutdown(&mut self) {}
    fn close_idle(&mut self) {}

    /// 返回配置视图（可选实现）。
    /// 如果插件有配置界面，返回 `Some(PluginView)`，
    /// app 层会将其嵌入设置中心或作为独立入口。
    fn settings_view(&mut self, _cx: &mut PluginCx<'_>) -> Option<PluginView> {
        None
    }

    fn on_tray_item_click(
        &mut self,
        _item_id: &TrayItemId,
        _rect: TrayItemRect,
        _cx: &mut PluginCx<'_>,
    ) -> anyhow::Result<()> {
        Ok(())
    }

    fn on_tray_popup_closed(
        &mut self,
        _item_id: &TrayItemId,
        _cx: &mut PluginCx<'_>,
    ) -> anyhow::Result<()> {
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Manifest {
    pub id: PluginId,
    pub name: Arc<str>,
    pub description: Arc<str>,
    pub icon: IconRef,
    pub keywords: Vec<Arc<str>>,
    pub prefixes: Vec<Arc<str>>,
    pub mode: ViewMode,
    pub window: WindowSpec,
    pub category: PluginCategory,
    pub status: PluginStatus,
    pub background: bool,
    pub dynamic_commands: bool,
    /// 是否有独立的配置界面（通过 `Plugin::settings_view()` 提供）
    #[serde(default)]
    pub has_settings: bool,
    #[serde(skip)]
    pub visual: Option<PluginVisualSpec>,
    #[serde(skip)]
    pub stats: Option<PluginStats>,
    #[serde(skip)]
    pub command_hint: Option<Arc<str>>,
    #[serde(skip)]
    pub command_prefixes: Vec<Arc<str>>,
}

impl Manifest {
    pub fn inline(
        id: impl Into<Arc<str>>,
        name: impl Into<Arc<str>>,
        description: impl Into<Arc<str>>,
        icon: IconRef,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            description: description.into(),
            icon,
            keywords: vec![],
            prefixes: vec![],
            mode: ViewMode::Inline,
            window: WindowSpec::auto(),
            category: PluginCategory::Tool,
            status: PluginStatus::Ready,
            background: false,
            dynamic_commands: false,
            has_settings: false,
            visual: None,
            stats: None,
            command_hint: None,
            command_prefixes: vec![],
        }
    }

    pub fn windowed(
        id: impl Into<Arc<str>>,
        name: impl Into<Arc<str>>,
        description: impl Into<Arc<str>>,
        icon: IconRef,
        size: WindowSize,
    ) -> Self {
        Self {
            mode: ViewMode::Window,
            window: WindowSpec::from_size(size),
            ..Self::inline(id, name, description, icon)
        }
    }

    pub fn with_keywords(
        mut self,
        keywords: impl IntoIterator<Item = impl Into<Arc<str>>>,
    ) -> Self {
        self.keywords = keywords.into_iter().map(Into::into).collect();
        self
    }

    pub fn with_prefixes(
        mut self,
        prefixes: impl IntoIterator<Item = impl Into<Arc<str>>>,
    ) -> Self {
        self.prefixes = prefixes.into_iter().map(Into::into).collect();
        self
    }

    pub fn with_dynamic_commands(mut self) -> Self {
        self.dynamic_commands = true;
        self
    }

    pub fn with_background(mut self) -> Self {
        self.background = true;
        self.status = PluginStatus::Background;
        self
    }

    pub fn with_visual(mut self, visual: PluginVisualSpec) -> Self {
        self.visual = Some(visual);
        self
    }

    pub fn with_stats(mut self, stats: PluginStats) -> Self {
        self.stats = Some(stats);
        self
    }

    pub fn with_command_hint(mut self, hint: impl Into<Arc<str>>) -> Self {
        self.command_hint = Some(hint.into());
        self
    }

    pub fn with_command_prefixes(
        mut self,
        prefixes: impl IntoIterator<Item = impl Into<Arc<str>>>,
    ) -> Self {
        self.command_prefixes = prefixes.into_iter().map(Into::into).collect();
        self
    }
}

pub fn recommended_plugin_command(
    manifest: Manifest,
    matchers: impl IntoIterator<Item = ContextMatcher>,
) -> Vec<Command> {
    vec![
        Command::plugin_open(
            manifest.id.as_ref(),
            manifest.name.as_ref(),
            manifest.description.as_ref(),
            manifest.keywords.iter().map(|s| s.as_ref()),
            manifest.prefixes.iter().map(|s| s.as_ref()),
            manifest.icon.as_str(),
        )
        .with_recommend_matchers(matchers),
    ]
}

pub fn panic_message(error: Box<dyn std::any::Any + Send>) -> String {
    if let Some(message) = error.downcast_ref::<String>() {
        message.clone()
    } else if let Some(message) = error.downcast_ref::<&'static str>() {
        (*message).to_string()
    } else {
        String::from("unknown panic payload")
    }
}
