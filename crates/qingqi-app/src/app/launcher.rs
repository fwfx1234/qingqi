use std::{
    collections::{HashMap, HashSet},
    panic::{AssertUnwindSafe, catch_unwind},
    rc::Rc,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use gpui::{
    App, AppContext, Context, Entity, Focusable, InteractiveElement, IntoElement, KeyDownEvent,
    ParentElement, Render, ScrollStrategy, SharedString, StatefulInteractiveElement, Styled,
    Subscription, Task, UniformListScrollHandle, Window, div, prelude::FluentBuilder, px, size,
    uniform_list,
};
use qingqi_ui::components::input::{Enter, Escape, Input, InputState, MoveDown, MoveUp};
use qingqi_ui::components::scroll::Scrollbar;
use qingqi_ui::components::theme::Theme;
use qingqi_ui::{theme, ui};

use crate::{
    app::{
        app_catalog::AppCatalog,
        window_controller::{PluginOpenTrace, WindowControllerHandle},
    },
    core::clipboard::current_payload,
};
use qingqi_core::command_usage::CommandUsage;
use qingqi_core::plugin::{InlineView, ListView, PluginListItem, PluginManager};
use qingqi_plugin::command::{
    Activation, Command, CommandKind, MatchScore, build_launcher_context,
};
use qingqi_plugin::events::{AppEventBus, AppEventKind};
use qingqi_plugin::plugin_spec::{PluginStatus, ViewMode, WindowSize};

// ── Design A · Deep Frost (launcher-glass-5.html), default light mode

const INPUT_HEIGHT: f32 = 60.0;
const QUERY_INPUT_HEIGHT: f32 = 36.0;
const ROW_HEIGHT: f32 = 64.0;
const HEADER_HEIGHT: f32 = INPUT_HEIGHT + 10.0;
const RESULTS_PADDING_TOP: f32 = 8.0;
const RESULTS_PADDING_BOTTOM: f32 = 14.0;
const ROW_GAP: f32 = 6.0;
const ROW_SLOT: f32 = ROW_HEIGHT + ROW_GAP;
const VISIBLE_ROWS: usize = 6;
const RESULTS_MAX_HEIGHT: f32 =
    RESULTS_PADDING_TOP + RESULTS_PADDING_BOTTOM + ROW_SLOT * VISIBLE_ROWS as f32 - ROW_GAP;
const LAUNCHER_WIDTH: f32 = 800.0;
const EMPTY_RESULTS_HEIGHT: f32 = 180.0;
const SEARCH_DEBOUNCE: Duration = Duration::from_millis(70);
const COMMAND_SEARCH_LIMIT: usize = 5_000;
const PLUGIN_LIST_PREFETCH_THRESHOLD: usize = 40;
static PLUGIN_OPEN_TRACE_ID: AtomicU64 = AtomicU64::new(1);

enum LauncherMode {
    Search,
    InlinePlugin {
        view: Box<dyn InlineView>,
    },
    ListPlugin {
        view: Box<dyn ListView>,
        items: Rc<Vec<PluginListItem>>,
        selected: usize,
    },
}

#[derive(Clone, Copy)]
struct PluginVisual {
    mode: ViewMode,
    status: PluginStatus,
}

pub struct Launcher {
    plugin_manager: Arc<Mutex<PluginManager>>,
    app_catalog: Arc<AppCatalog>,
    plugin_visuals: HashMap<String, PluginVisual>,
    pub query_input: Option<Entity<InputState>>,
    results: Rc<Vec<Command>>,
    selected: usize,
    results_visible_start: usize,
    message: String,
    window_controller: Option<WindowControllerHandle>,
    last_query: String,
    pending_query: String,
    search_generation: u64,
    last_window_height: f32,
    results_scroll: UniformListScrollHandle,
    plugin_list_scroll: UniformListScrollHandle,
    plugin_list_visible_start: usize,
    clipboard_boost_map: HashMap<String, i32>,
    search_task: Option<Task<()>>,
    event_task: Option<Task<()>>,
    mode: LauncherMode,
    _subscriptions: Vec<Subscription>,
}

impl Launcher {
    pub fn window_width() -> f32 {
        LAUNCHER_WIDTH
    }

    pub fn min_window_height() -> f32 {
        HEADER_HEIGHT + Self::results_height_for_count(1)
    }

    pub fn window_height_for_results(results_len: usize) -> f32 {
        HEADER_HEIGHT + Self::results_height_for_count(results_len)
    }

    pub fn default_window_height() -> f32 {
        HEADER_HEIGHT + RESULTS_MAX_HEIGHT
    }

    pub fn new(
        plugin_manager: Arc<Mutex<PluginManager>>,
        app_catalog: Arc<AppCatalog>,
        _cx: &App,
    ) -> Self {
        let (plugin_commands, plugin_visuals, usage) = {
            let manager = plugin_manager.lock().unwrap_or_else(|e| {
                tracing::error!("plugin manager poisoned, recovering");
                e.into_inner()
            });
            let plugin_visuals = manager
                .manifests()
                .into_iter()
                .map(|manifest| {
                    (
                        manifest.id.to_string(),
                        PluginVisual {
                            mode: manifest.mode,
                            status: manifest.status,
                        },
                    )
                })
                .collect();
            let usage = manager.usage_map();
            (manager.catalog_commands(), plugin_visuals, usage)
        };
        let mut all_commands = app_catalog.search("", COMMAND_SEARCH_LIMIT);
        all_commands.extend(plugin_commands);
        let results = Launcher::build_default_results(&all_commands, &plugin_visuals, &usage);
        Self {
            plugin_manager,
            app_catalog,
            plugin_visuals,
            query_input: None,
            results,
            selected: 0,
            clipboard_boost_map: HashMap::new(),
            results_visible_start: 0,
            message: String::from("搜索功能或打开应用..."),
            window_controller: None,
            last_query: String::new(),
            pending_query: String::new(),
            search_generation: 0,
            last_window_height: 0.0,
            results_scroll: UniformListScrollHandle::new(),
            plugin_list_scroll: UniformListScrollHandle::new(),
            plugin_list_visible_start: 0,
            search_task: None,
            event_task: None,
            mode: LauncherMode::Search,
            _subscriptions: Vec::new(),
        }
    }

    pub fn initialize_async(&mut self, events: AppEventBus, cx: &mut Context<Self>) {
        self.start_event_watch(events, cx);
    }

    fn start_event_watch(&mut self, events: AppEventBus, cx: &mut Context<Self>) {
        if self.event_task.is_some() {
            return;
        }

        self.event_task = Some(cx.spawn(async move |launcher, async_cx| {
            let receiver = Arc::new(Mutex::new(events.subscribe()));
            loop {
                let rx = Arc::clone(&receiver);
                let event = async_cx
                    .background_executor()
                    .spawn(async move { rx.lock().ok()?.recv().ok() })
                    .await;
                let Some(event) = event else {
                    break;
                };
                if event.kind == AppEventKind::CommandsChanged {
                    let _ = launcher.update(async_cx, |launcher, cx| {
                        if event.source.as_ref() != "app-catalog" {
                            launcher
                                .plugin_manager
                                .lock()
                                .unwrap_or_else(|e| {
                                    tracing::error!("plugin manager poisoned, recovering");
                                    e.into_inner()
                                })
                                .rebuild_command_catalog()
                                .unwrap_or_else(
                                    |error| tracing::warn!(error = %error, "command catalog rebuild failed"),
                                );
                        }
                        launcher.refresh_results_after_commands_changed(cx);
                        cx.notify();
                    });
                }
            }
        }));
    }

    /// 事件驱动：唤起启动器时，从 DB 读最新使用数据重建排序。
    pub fn refresh_on_show(&mut self, cx: &mut App) {
        self.refresh_plugin_visuals();
        let commands = self.default_commands_with_clipboard();
        let query = self.query(cx);
        if query.trim().is_empty() {
            self.results = self.default_results(&commands, &self.plugin_visuals);
            self.selected = self.selected.min(self.results.len().saturating_sub(1));
        } else {
            self.results = Rc::new(self.query_commands(&query));
            self.selected = 0;
            self.results_visible_start = 0;
            self.results_scroll.scroll_to_item(0, ScrollStrategy::Top);
        }
        cx.refresh_windows();
    }

    fn refresh_results_after_commands_changed(&mut self, cx: &mut Context<Self>) {
        let commands = self.default_commands_with_clipboard();

        let query = self.query(cx);
        if matches!(self.mode, LauncherMode::Search) {
            self.last_query = query.clone();
            self.pending_query = query.clone();
            if query.trim().is_empty() {
                self.results = self.default_results(&commands, &self.plugin_visuals);
            } else {
                self.results = Rc::new(self.query_commands(&query));
            }
            self.selected = self.selected.min(self.results.len().saturating_sub(1));
            // Preserve the current scroll offset: this runs on every background
            // `CommandsChanged` event, and forcing `scroll_to_item` here would snap the
            // list back to the top mid-wheel-scroll. Keyboard navigation re-aligns the
            // viewport on demand via `scroll_selection_into_view`.
            self.update_message();
        }

        if let LauncherMode::ListPlugin {
            view,
            items,
            selected,
        } = &mut self.mode
        {
            let plugin_id = view.plugin_id().to_string();
            let next_items = catch_unwind(AssertUnwindSafe(|| view.on_input_changed(&query, cx)))
                .unwrap_or_else(|error| {
                    tracing::error!(
                        plugin_id = %plugin_id,
                        error = %qingqi_plugin::plugin::panic_message(error),
                        "plugin panicked in on_input_changed (list refresh)"
                    );
                    Vec::new()
                });
            merge_plugin_list_items(items, next_items);
            *selected = (*selected).min(items.len().saturating_sub(1));
            self.plugin_list_visible_start = visible_start_for_selection(*selected);
        }
    }

    pub fn attach_handle(&mut self, _handle: Entity<Launcher>) {
        // No longer needed — cx.entity() is used in render instead.
        // Keep method as no-op for compatibility with window_controller.rs.
    }

    pub fn attach_window_controller(&mut self, handle: WindowControllerHandle) {
        self.window_controller = Some(handle);
    }

    pub fn attach_query_input(&mut self, input: Entity<InputState>) {
        self.query_input = Some(input);
    }

    pub fn bind_query_input_keys(&self, handle: Entity<Launcher>, cx: &mut Context<Self>) {
        let Some(input) = self.query_input.clone() else {
            return;
        };
        let weak_launcher = handle.downgrade();
        input.update(cx, |_, _| {
            // key bindings for up/down/enter/escape are handled via Launcher's
            // capture_key_down listener on the parent container.
        });
        let _ = weak_launcher;
    }

    pub fn focus_query_input(&self, window: &mut Window, cx: &App) {
        if let Some(input) = self.query_input.as_ref() {
            window.focus(&input.read(cx).focus_handle(cx));
        } else {
        }
    }

    #[allow(dead_code)]
    pub fn configure_query_input(_input: &mut InputState, _cx: &Context<InputState>) {
        // Style is now handled via the Input wrapper element and CSS-like styling.
    }

    fn default_results(
        &self,
        commands: &[Command],
        visuals: &HashMap<String, PluginVisual>,
    ) -> Rc<Vec<Command>> {
        let usage = self
            .plugin_manager
            .lock()
            .map(|pm| pm.usage_map())
            .unwrap_or_default();
        Self::build_default_results(commands, visuals, &usage)
    }

    fn build_default_results(
        commands: &[Command],
        visuals: &HashMap<String, PluginVisual>,
        usage: &HashMap<String, CommandUsage>,
    ) -> Rc<Vec<Command>> {
        // 默认列表无关键字/意图，全部置零，交由唯一排序函数按
        // 「使用度(含时间衰减) → 插件优先 → 名称」排序，与查询列表共用同一逻辑。
        let scored = commands
            .iter()
            .filter(|item| Self::is_default_command(item, visuals))
            .map(|item| (MatchScore::default(), item.clone()))
            .collect::<Vec<_>>();
        let now = time::OffsetDateTime::now_utc().unix_timestamp();
        Rc::new(PluginManager::sort_commands(
            scored,
            usage,
            &HashMap::new(),
            now,
        ))
    }

    fn is_default_command(item: &Command, visuals: &HashMap<String, PluginVisual>) -> bool {
        match item.kind {
            CommandKind::App => true,
            CommandKind::DynamicAction => true,
            CommandKind::Plugin => visuals
                .get(&item.plugin_id)
                .map(|visual| visual.status != PluginStatus::Preview)
                .unwrap_or(true),
        }
    }

    pub fn observe_query_input(&mut self, cx: &mut Context<Self>) {
        let Some(query_input) = self.query_input.clone() else {
            tracing::warn!("observe_query_input: no query_input");
            return;
        };
        tracing::info!("observe_query_input: subscribing to InputState changes");
        // Guard against duplicate calls — clear old subscriptions
        if !self._subscriptions.is_empty() {
            self._subscriptions.clear();
        }
        let subscription = cx.observe(&query_input, |launcher, _, cx| {
            launcher.handle_query_changed(cx);
        });
        self._subscriptions.push(subscription);
    }

    fn query(&self, cx: &App) -> String {
        self.query_input
            .as_ref()
            .map(|input| input.read(cx).value().to_string())
            .unwrap_or_default()
    }

    fn perform_search_for_query(&mut self, query: String, _cx: &App) {
        self.last_query = query.clone();
        self.pending_query = query.clone();
        let query_empty = query.trim().is_empty();

        if query_empty {
            let commands = self.default_commands_with_clipboard();
            self.results = self.default_results(&commands, &self.plugin_visuals);
            self.selected = self.selected.min(self.results.len().saturating_sub(1));
            self.results_visible_start = visible_start_for_selection(self.selected);
            self.results_scroll
                .scroll_to_item(self.selected, ScrollStrategy::Top);
            return;
        }

        let query_commands = self.query_commands(&query);
        self.results = Rc::new(query_commands);
        self.selected = self.selected.min(self.results.len().saturating_sub(1));
        self.results_visible_start = visible_start_for_selection(self.selected);
        self.results_scroll
            .scroll_to_item(self.selected, ScrollStrategy::Top);
    }

    fn refresh_plugin_visuals(&mut self) {
        if let Ok(manager) = self.plugin_manager.lock() {
            self.plugin_visuals = manager
                .manifests()
                .into_iter()
                .map(|m| {
                    (
                        m.id.to_string(),
                        PluginVisual {
                            mode: m.mode,
                            status: m.status,
                        },
                    )
                })
                .collect();
        }
    }

    fn default_commands_with_clipboard(&mut self) -> Vec<Command> {
        let mut commands = self.app_catalog.search("", COMMAND_SEARCH_LIMIT);
        commands.extend(
            self.plugin_manager
                .lock()
                .unwrap_or_else(|e| {
                    tracing::error!("plugin manager poisoned, recovering");
                    e.into_inner()
                })
                .catalog_commands(),
        );
        commands
    }

    fn query_commands(&mut self, query: &str) -> Vec<Command> {
        let mut commands = self.app_catalog.search(query, COMMAND_SEARCH_LIMIT);
        commands.extend(
            self.plugin_manager
                .lock()
                .unwrap_or_else(|e| {
                    tracing::error!("plugin manager poisoned, recovering");
                    e.into_inner()
                })
                .query_catalog_commands_with_clipboard(
                    query,
                    COMMAND_SEARCH_LIMIT,
                    &self.clipboard_boost_map,
                ),
        );

        let mut seen = HashSet::new();
        let commands = commands
            .into_iter()
            .filter(|command| seen.insert(command.id.clone()))
            .collect::<Vec<_>>();
        let known_prefixes = commands
            .iter()
            .flat_map(|command| command.prefixes.iter().cloned())
            .collect::<Vec<_>>();
        let context = build_launcher_context(query, &known_prefixes);
        let scored = commands
            .into_iter()
            .filter_map(|command| {
                command
                    .score_with_context(&context)
                    .map(|matched| (matched, command))
            })
            .collect::<Vec<_>>();
        let usage = self
            .plugin_manager
            .lock()
            .map(|pm| pm.usage_map())
            .unwrap_or_default();
        // 与默认列表共用 PluginManager 的唯一排序函数（加权融合 + clipboard boost）。
        let now = time::OffsetDateTime::now_utc().unix_timestamp();
        PluginManager::sort_commands(scored, &usage, &self.clipboard_boost_map, now)
    }

    fn handle_query_changed(&mut self, cx: &mut Context<Self>) {
        let query = self.query(cx);
        match &mut self.mode {
            LauncherMode::Search => self.schedule_search(cx),
            LauncherMode::InlinePlugin { view, .. } => {
                let plugin_id = view.plugin_id().to_string();
                let result = catch_unwind(AssertUnwindSafe(|| view.on_input_changed(&query, cx)));
                if let Err(error) = result {
                    tracing::error!(
                        plugin_id = %plugin_id,
                        error = %qingqi_plugin::plugin::panic_message(error),
                        "plugin panicked in on_input_changed (inline)"
                    );
                }
                cx.notify();
            }
            LauncherMode::ListPlugin {
                view,
                items,
                selected,
                ..
            } => {
                let plugin_id = view.plugin_id().to_string();
                let result = catch_unwind(AssertUnwindSafe(|| view.on_input_changed(&query, cx)));
                match result {
                    Ok(new_items) => {
                        *items = Rc::new(new_items);
                    }
                    Err(error) => {
                        tracing::error!(
                            plugin_id = %plugin_id,
                            error = %qingqi_plugin::plugin::panic_message(error),
                            "plugin panicked in on_input_changed (list)"
                        );
                    }
                }
                *selected = (*selected).min(items.len().saturating_sub(1));
                self.plugin_list_visible_start = visible_start_for_selection(*selected);
                cx.notify();
            }
        }
    }

    fn schedule_search(&mut self, cx: &mut Context<Self>) {
        let query = self.query(cx);
        self.pending_query = query.clone();
        self.search_generation = self.search_generation.wrapping_add(1);
        let generation = self.search_generation;

        self.search_task = Some(cx.spawn(async move |launcher, async_cx| {
            async_cx.background_executor().timer(SEARCH_DEBOUNCE).await;
            let _ = launcher.update(async_cx, |launcher, cx| {
                if launcher.search_generation != generation
                    || launcher.pending_query == launcher.last_query
                {
                    return;
                }

                launcher.perform_search_for_query(query, cx);
                launcher.update_message();
                cx.notify();
            });
        }));
    }

    fn update_message(&mut self) {
        let count = self.results.len();
        self.message = if count > 0 {
            format!("共匹配 {} 项", count)
        } else {
            "未找到匹配的功能".into()
        };
    }

    fn selected_item(&self) -> Option<&Command> {
        self.results.get(self.selected)
    }

    fn results_height_for_count(count: usize) -> f32 {
        if count == 0 {
            return RESULTS_PADDING_TOP + EMPTY_RESULTS_HEIGHT + RESULTS_PADDING_BOTTOM;
        }

        let visible = count.min(VISIBLE_ROWS) as f32;
        let content_height =
            RESULTS_PADDING_TOP + ROW_SLOT * visible - ROW_GAP + RESULTS_PADDING_BOTTOM;
        content_height.min(RESULTS_MAX_HEIGHT)
    }

    fn open_selected(&mut self, window: &mut Window, cx: &mut App) {
        let trace = PluginOpenTrace::new(PLUGIN_OPEN_TRACE_ID.fetch_add(1, Ordering::Relaxed));
        match &mut self.mode {
            LauncherMode::Search => {
                let Some(item) = self.selected_item().cloned() else {
                    return;
                };
                log_launcher_enter_started(
                    item.plugin_id.as_str(),
                    trace,
                    "search result",
                    Some(item.title.as_str()),
                );
                self.open_command(item, window, cx, trace);
            }
            LauncherMode::InlinePlugin { view, .. } => {
                let plugin_id = view.plugin_id().to_string();
                log_launcher_enter_started(&plugin_id, trace, "inline plugin", None);
                let enter_started = Instant::now();
                let confirmed = catch_unwind(AssertUnwindSafe(|| view.on_enter(cx)))
                    .unwrap_or_else(|error| {
                        tracing::error!(
                            plugin_id = %plugin_id,
                            error = %qingqi_plugin::plugin::panic_message(error),
                            "plugin panicked in on_enter (inline)"
                        );
                        false
                    });
                if confirmed {
                    log_launcher_step(
                        &plugin_id,
                        "inline plugin enter",
                        enter_started,
                        Some(trace),
                    );
                    log_launcher_total(&plugin_id, trace);
                    self.close_window_app(window, cx);
                } else {
                    log_launcher_step(
                        &plugin_id,
                        "inline plugin enter",
                        enter_started,
                        Some(trace),
                    );
                }
            }
            LauncherMode::ListPlugin {
                view,
                items,
                selected,
                ..
            } => {
                let Some(item) = items.get(*selected).cloned() else {
                    return;
                };
                if item.enabled {
                    let plugin_id = view.plugin_id().to_string();
                    log_launcher_enter_started(
                        &plugin_id,
                        trace,
                        "list plugin item",
                        Some(item.title.as_str()),
                    );
                    let select_started = Instant::now();
                    self.plugin_manager
                        .lock()
                        .unwrap_or_else(|e| {
                            tracing::error!("plugin manager poisoned, recovering");
                            e.into_inner()
                        })
                        .record_usage_key_background(plugin_list_usage_key(&item).to_string(), cx);
                    let item_id = item.id.clone();
                    let result = catch_unwind(AssertUnwindSafe(|| {
                        view.on_list_item_selected(&item_id, cx)
                    }));
                    if let Err(error) = result {
                        tracing::error!(
                            plugin_id = %plugin_id,
                            error = %qingqi_plugin::plugin::panic_message(error),
                            "plugin panicked in on_list_item_selected"
                        );
                    }
                    log_launcher_step(
                        &plugin_id,
                        "list item selected",
                        select_started,
                        Some(trace),
                    );
                    log_launcher_total(&plugin_id, trace);
                    self.close_window_app(window, cx);
                }
            }
        }
    }

    fn open_command(
        &mut self,
        item: Command,
        window: &mut Window,
        cx: &mut App,
        trace: PluginOpenTrace,
    ) {
        let started = Instant::now();
        self.plugin_manager
            .lock()
            .unwrap_or_else(|e| {
                tracing::error!("plugin manager poisoned, recovering");
                e.into_inner()
            })
            .record_command_launch_background(&item, cx);
        let activation = item.activation.clone();
        let Activation::Open { plugin_id } = &activation else {
            if let Some(window_controller) = self.window_controller.clone() {
                let _ = crate::app::runtime::run_command_with_trace(
                    window_controller,
                    activation,
                    cx,
                    Some(trace),
                );
            }
            self.close_window_app(window, cx);
            return;
        };

        let visual = self.plugin_visuals.get(plugin_id).cloned();
        let query = self.query(cx);
        let mut context = build_launcher_context(&query, &item.prefixes);
        if query.trim().is_empty() {
            context.clipboard_payload = current_payload(cx);
        }
        let launch_input =
            item.launch_input_with_context(&query, &context, &self.clipboard_boost_map);
        match visual.map(|visual| visual.mode).unwrap_or(ViewMode::Window) {
            ViewMode::Window => {
                if let Some(window_controller) = self.window_controller.clone() {
                    let _ = crate::app::runtime::run_command_with_input_with_trace(
                        window_controller,
                        activation.clone(),
                        cx,
                        Some(trace),
                        Some(launch_input.clone()),
                    );
                }
                log_launcher_step(
                    plugin_id,
                    "launcher schedule window open",
                    started,
                    Some(trace),
                );
                self.close_window_app(window, cx);
            }
            ViewMode::Inline => {
                let view_started = Instant::now();
                let view_result = self
                    .plugin_manager
                    .lock()
                    .unwrap_or_else(|e| {
                        tracing::error!("plugin manager poisoned, recovering");
                        e.into_inner()
                    })
                    .open_inline_view(plugin_id, cx);
                log_launcher_step(plugin_id, "open inline view", view_started, Some(trace));
                match view_result {
                    Ok(mut view) => {
                        let input_started = Instant::now();
                        view.on_input_changed(&launch_input, cx);
                        log_launcher_step(
                            plugin_id,
                            "inline initial input",
                            input_started,
                            Some(trace),
                        );
                        self.mode = LauncherMode::InlinePlugin { view };
                        self.enter_plugin_mode_input(&launch_input, window, cx);
                    }
                    Err(error) => {
                        tracing::warn!(
                            plugin_id,
                            trace_id = trace.id,
                            error = %error,
                            "open inline plugin failed"
                        );
                        self.run_command_with_input(
                            item.activation,
                            Some(launch_input.clone()),
                            cx,
                        );
                        self.close_window_app(window, cx);
                    }
                }
                log_launcher_step(plugin_id, "launcher open command", started, Some(trace));
                log_launcher_total(plugin_id, trace);
            }
            ViewMode::List => {
                let view_started = Instant::now();
                let view_result = self
                    .plugin_manager
                    .lock()
                    .unwrap_or_else(|e| {
                        tracing::error!("plugin manager poisoned, recovering");
                        e.into_inner()
                    })
                    .open_list_view(plugin_id, cx);
                log_launcher_step(plugin_id, "open list view", view_started, Some(trace));
                match view_result {
                    Ok(mut view) => {
                        let list_started = Instant::now();
                        let items = view.on_input_changed(&launch_input, cx);
                        log_launcher_step(
                            plugin_id,
                            "list initial input",
                            list_started,
                            Some(trace),
                        );
                        self.mode = LauncherMode::ListPlugin {
                            view,
                            items: Rc::new(items),
                            selected: 0,
                        };
                        self.plugin_list_visible_start = 0;
                        self.enter_plugin_mode_input(&launch_input, window, cx);
                        self.plugin_list_scroll
                            .scroll_to_item(0, ScrollStrategy::Top);
                    }
                    Err(error) => {
                        tracing::warn!(
                            plugin_id,
                            trace_id = trace.id,
                            error = %error,
                            "open list plugin failed"
                        );
                        self.run_command_with_input(
                            item.activation,
                            Some(launch_input.clone()),
                            cx,
                        );
                        self.close_window_app(window, cx);
                    }
                }
                log_launcher_step(plugin_id, "launcher open command", started, Some(trace));
                log_launcher_total(plugin_id, trace);
            }
        }
    }

    fn enter_plugin_mode_input(&mut self, text: &str, window: &mut Window, cx: &mut App) {
        self.set_query_text(text, window, cx);
        self.last_query = text.to_string();
        self.pending_query = text.to_string();
    }

    fn set_query_text(&self, text: &str, window: &mut Window, cx: &mut App) {
        if let Some(input) = self.query_input.clone() {
            let owned = SharedString::from(text.to_string());
            input.update(cx, |input, input_cx| {
                if input.value().as_ref() != text {
                    input.set_value(&owned, window, input_cx);
                }
            });
        }
    }

    fn run_command_with_input(
        &mut self,
        activation: Activation,
        launch_input: Option<String>,
        cx: &mut App,
    ) -> Option<String> {
        if let Some(window_controller) = self.window_controller.clone() {
            crate::app::runtime::run_command_with_input(
                window_controller,
                activation,
                cx,
                launch_input,
            )
        } else {
            tracing::warn!("launcher missing window controller while running command");
            None
        }
    }

    fn move_selection(&mut self, delta: isize, cx: &mut Context<Self>) {
        let started = Instant::now();
        let (len, selected, visible_start, scroll_handle) = match &mut self.mode {
            LauncherMode::Search => (
                self.results.len(),
                &mut self.selected,
                &mut self.results_visible_start,
                &self.results_scroll,
            ),
            LauncherMode::ListPlugin {
                items, selected, ..
            } => (
                items.len(),
                selected,
                &mut self.plugin_list_visible_start,
                &self.plugin_list_scroll,
            ),
            LauncherMode::InlinePlugin { .. } => return,
        };
        if len == 0 {
            *selected = 0;
            *visible_start = 0;
            cx.notify();
            return;
        }
        let next = (*selected as isize + delta).clamp(0, len as isize - 1) as usize;
        if next == *selected {
            return;
        }
        *selected = next;
        scroll_selection_into_view(next, len, visible_start, scroll_handle);
        self.maybe_prefetch_plugin_items(next.saturating_add(VISIBLE_ROWS), cx);
        log_slow_launcher_interaction(
            "move selection",
            started,
            &[("selected", next.to_string()), ("items", len.to_string())],
        );
        cx.notify();
    }

    fn maybe_prefetch_plugin_items(&mut self, visible_end: usize, cx: &mut Context<Self>) {
        let query = self.query(cx);
        if let LauncherMode::ListPlugin { view, items, .. } = &mut self.mode {
            let remaining = items.len().saturating_sub(visible_end);
            if remaining > PLUGIN_LIST_PREFETCH_THRESHOLD {
                return;
            }

            let plugin_id = view.plugin_id().to_string();
            let more_items = catch_unwind(AssertUnwindSafe(|| view.on_input_changed(&query, cx)))
                .unwrap_or_else(|error| {
                    tracing::error!(
                        plugin_id = %plugin_id,
                        error = %qingqi_plugin::plugin::panic_message(error),
                        "plugin panicked in on_input_changed (prefetch)"
                    );
                    Vec::new()
                });
            if more_items.len() > items.len() {
                merge_plugin_list_items(items, more_items);
            }
        }
    }

    fn select_prev(&mut self, cx: &mut Context<Self>) {
        self.move_selection(-1, cx);
    }

    fn select_next(&mut self, cx: &mut Context<Self>) {
        self.move_selection(1, cx);
    }

    fn confirm(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.open_selected(window, cx);
        cx.notify();
    }

    fn handle_launcher_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let started = Instant::now();
        match event.keystroke.key.as_str() {
            "up" => {
                self.select_prev(cx);
                log_slow_launcher_interaction("key up", started, &[]);
                cx.stop_propagation();
            }
            "down" => {
                self.select_next(cx);
                log_slow_launcher_interaction("key down", started, &[]);
                cx.stop_propagation();
            }
            "enter" => {
                self.confirm(window, cx);
                log_slow_launcher_interaction("key enter", started, &[]);
                cx.stop_propagation();
            }
            "escape" => {
                self.dismiss(window, cx);
                log_slow_launcher_interaction("key escape", started, &[]);
                cx.stop_propagation();
            }
            _ => {}
        }
    }

    fn dismiss(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !matches!(self.mode, LauncherMode::Search) {
            self.close_plugin_mode(window, cx);
            return;
        }
        if let Some(input) = self.query_input.clone()
            && !input.read(cx).value().is_empty()
        {
            input.update(cx, |input, cx| input.set_value("", window, cx));
            return;
        }
        self.close_window(window, cx);
    }

    fn close_plugin_mode(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match std::mem::replace(&mut self.mode, LauncherMode::Search) {
            LauncherMode::InlinePlugin { mut view, .. } => {
                let plugin_id = view.plugin_id().to_string();
                let result = catch_unwind(AssertUnwindSafe(|| view.on_close()));
                if let Err(error) = result {
                    tracing::error!(
                        plugin_id = %plugin_id,
                        error = %qingqi_plugin::plugin::panic_message(error),
                        "plugin panicked in on_close (inline)"
                    );
                }
            }
            LauncherMode::ListPlugin { mut view, .. } => {
                let plugin_id = view.plugin_id().to_string();
                let result = catch_unwind(AssertUnwindSafe(|| view.on_close()));
                if let Err(error) = result {
                    tracing::error!(
                        plugin_id = %plugin_id,
                        error = %qingqi_plugin::plugin::panic_message(error),
                        "plugin panicked in on_close (list)"
                    );
                }
            }
            LauncherMode::Search => {}
        }
        self.results_scroll.scroll_to_item(0, ScrollStrategy::Top);
        self.results_visible_start = 0;
        self.plugin_list_visible_start = 0;
        let query = self.query(cx);
        if query.trim().is_empty() {
            let commands = self.default_commands_with_clipboard();
            self.results = self.default_results(&commands, &self.plugin_visuals);
            self.selected = self.selected.min(self.results.len().saturating_sub(1));
            self.results_visible_start = visible_start_for_selection(self.selected);
        } else {
            self.results = Rc::new(self.query_commands(&query));
            self.selected = self.selected.min(self.results.len().saturating_sub(1));
            self.results_visible_start = visible_start_for_selection(self.selected);
        }
        self.update_message();
        if let Some(input) = self.query_input.clone() {
            window.focus(&input.read(cx).focus_handle(cx));
        }
        cx.notify();
    }

    /// Must be called before window removal to ensure plugin views get on_close().
    pub fn cleanup_before_close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !matches!(self.mode, LauncherMode::Search) {
            self.close_plugin_mode(window, cx);
        }
    }

    fn close_window(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // Clean up plugin mode — ensures on_close() is called
        if !matches!(self.mode, LauncherMode::Search) {
            self.close_plugin_mode(window, cx);
        }
        if let Some(controller) = self.window_controller.as_ref() {
            controller
                .lock()
                .unwrap_or_else(|e| {
                    tracing::error!("plugin manager poisoned, recovering");
                    e.into_inner()
                })
                .clear_launcher_window();
        }
        window.defer(cx, |window, _cx| window.remove_window());
    }

    fn close_window_app(&mut self, window: &mut Window, cx: &mut App) {
        // Clean up plugin mode — inline because close_plugin_mode needs &mut Context<Self>
        if !matches!(self.mode, LauncherMode::Search) {
            match std::mem::replace(&mut self.mode, LauncherMode::Search) {
                LauncherMode::InlinePlugin { mut view, .. } => {
                    let _ = catch_unwind(AssertUnwindSafe(|| view.on_close()));
                }
                LauncherMode::ListPlugin { mut view, .. } => {
                    let _ = catch_unwind(AssertUnwindSafe(|| view.on_close()));
                }
                LauncherMode::Search => {}
            }
        }
        if let Some(controller) = self.window_controller.as_ref() {
            controller
                .lock()
                .unwrap_or_else(|e| {
                    tracing::error!("plugin manager poisoned, recovering");
                    e.into_inner()
                })
                .clear_launcher_window();
        }
        window.defer(cx, |window, _cx| window.remove_window());
    }
}

impl Drop for Launcher {
    fn drop(&mut self) {
        self.search_task.take();
        self.event_task.take();
        self._subscriptions.clear();
        match std::mem::replace(&mut self.mode, LauncherMode::Search) {
            LauncherMode::InlinePlugin { mut view, .. } => {
                let _ = catch_unwind(AssertUnwindSafe(|| view.on_close()));
            }
            LauncherMode::ListPlugin { mut view, .. } => {
                let _ = catch_unwind(AssertUnwindSafe(|| view.on_close()));
            }
            LauncherMode::Search => {}
        }
    }
}

impl Render for Launcher {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let render_started = Instant::now();
        let desired_height = match &self.mode {
            LauncherMode::Search => Self::window_height_for_results(self.results.len()),
            LauncherMode::InlinePlugin { .. } => HEADER_HEIGHT + RESULTS_MAX_HEIGHT,
            LauncherMode::ListPlugin { items, .. } => Self::window_height_for_results(items.len()),
        };
        if (desired_height - self.last_window_height).abs() > 0.5 {
            window.resize(size(px(LAUNCHER_WIDTH), px(desired_height)));
            self.last_window_height = desired_height;
        }

        let t = Theme::global(cx);
        let dark = t.is_dark();
        let title_color = t.foreground;
        let placeholder_color = t.muted_foreground;
        // 真正的模糊来自 qingqi-platform 挂的 NSVisualEffectView，这里只叠一层薄玻璃色；
        // 浅色模式过去是 0.98，等于把模糊整片盖死成实色。
        let launcher_glass =
            theme::rgba_with_alpha(t.background.into(), if dark { 0.28 } else { 0.62 });
        let soft_line = theme::rgba_with_alpha(t.border.into(), if dark { 0.04 } else { 0.9 });
        let keycap_bg = t.muted;
        let muted_fg = t.muted_foreground;
        let handle = Some(cx.entity());
        let query_input = self.query_input.clone();
        let query = self.query(cx);
        let results = self.results.clone();
        let selected = self.selected;
        let search_mode = matches!(self.mode, LauncherMode::Search);
        let inline_mode = matches!(self.mode, LauncherMode::InlinePlugin { .. });
        let list_items = match &self.mode {
            LauncherMode::ListPlugin { items, .. } => items.clone(),
            _ => Rc::new(Vec::new()),
        };
        let list_selected = match &self.mode {
            LauncherMode::ListPlugin { selected, .. } => *selected,
            _ => 0,
        };
        log_slow_launcher_interaction(
            "render prepare",
            render_started,
            &[
                ("results", self.results.len().to_string()),
                ("selected", self.selected.to_string()),
            ],
        );

        div()
            .size_full()
            .bg(launcher_glass)
            .font_family(ui::font_ui())
            .text_color(title_color)
            .relative()
            .flex()
            .flex_col()
            .overflow_hidden()
            // Input registers Escape/Enter/MoveUp/MoveDown as actions, which
            // stops normal key bubbling. Capture these actions here so they
            // still work while the query field has focus.
            .capture_action(cx.listener(|this, _: &Escape, window, cx| {
                this.dismiss(window, cx);
            }))
            .capture_action(cx.listener(|this, _: &Enter, window, cx| {
                this.confirm(window, cx);
            }))
            .capture_action(cx.listener(|this, _: &MoveUp, _, cx| {
                this.select_prev(cx);
            }))
            .capture_action(cx.listener(|this, _: &MoveDown, _, cx| {
                this.select_next(cx);
            }))
            .capture_key_down(cx.listener(Self::handle_launcher_key))
            .child(
                div()
                    .relative()
                    .h(px(HEADER_HEIGHT))
                    .flex_none()
                    .w_full()
                    .px(px(20.0))
                    .border_b_1()
                    .border_color(soft_line)
                    .flex()
                    .items_center()
                    .gap(px(10.0))
                    .child(
                        div()
                            .size(px(24.0))
                            .rounded(px(8.0))
                            .bg(keycap_bg)
                            .flex()
                            .items_center()
                            .justify_center()
                            .text_size(px(13.0))
                            .text_color(muted_fg)
                            .child("⌥"),
                    )
                    .child(
                        query_input
                            .map(|input| {
                                div()
                                    .flex_1()
                                    .h(px(QUERY_INPUT_HEIGHT))
                                    .flex()
                                    .items_center()
                                    .child(Input::new(&input).appearance(false))
                                    .into_any_element()
                            })
                            .unwrap_or_else(|| {
                                div()
                                    .flex_1()
                                    .h(px(QUERY_INPUT_HEIGHT))
                                    .flex()
                                    .items_center()
                                    .text_size(px(14.0))
                                    .font_weight(gpui::FontWeight::MEDIUM)
                                    .text_color(placeholder_color)
                                    .child("搜索工具、命令、文件...")
                                    .into_any_element()
                            }),
                    ),
            )
            .when(search_mode, |launcher| {
                let results_clone = results.clone();
                let sel = selected;
                let scroll_handle = handle.clone();
                let results_count = results_clone.len();

                if results_count == 0 {
                    if query.is_empty() {
                        launcher
                    } else {
                        launcher.child(
                            div()
                                .id("launcher-results-empty")
                                .w_full()
                                .h(px(Self::results_height_for_count(0)))
                                .flex()
                                .items_center()
                                .justify_center()
                                .text_size(px(13.0))
                                .text_color(muted_fg)
                                .child("未找到匹配的功能"),
                        )
                    }
                } else {
                    launcher.child(
                        div()
                            .relative()
                            .h(px(Self::results_height_for_count(results_count)))
                            .max_h(px(RESULTS_MAX_HEIGHT))
                            .child(
                                uniform_list(
                                    "launcher-results",
                                    results_count,
                                    move |range, _window, rcx| {
                                        let t_results = Theme::global(rcx);
                                        range
                                            .map(|idx| {
                                                let item = results_clone[idx].clone();
                                                div()
                                                    .h(px(ROW_SLOT))
                                                    .flex_none()
                                                    .pb(px(ROW_GAP))
                                                    .child(result_row(
                                                        scroll_handle.clone(),
                                                        item,
                                                        idx == sel,
                                                        idx,
                                                        &t_results,
                                                    ))
                                            })
                                            .collect::<Vec<_>>()
                                    },
                                )
                                .track_scroll(self.results_scroll.clone())
                                .size_full()
                                .px(px(12.0))
                                .pt(px(RESULTS_PADDING_TOP))
                                .pb(px(RESULTS_PADDING_BOTTOM)),
                            )
                            .child(Scrollbar::vertical(&self.results_scroll)),
                    )
                }
            })
            .when(inline_mode, |launcher| {
                // Resolve auto-height preference from the plugin manifest
                // before rendering, so we can size the container accordingly.
                let use_auto_height = match &self.mode {
                    LauncherMode::InlinePlugin { view, .. } => self
                        .plugin_manager
                        .lock()
                        .unwrap_or_else(|e| {
                            tracing::error!("plugin manager poisoned, recovering");
                            e.into_inner()
                        })
                        .manifests()
                        .into_iter()
                        .any(|m| {
                            m.id.as_ref() == view.plugin_id().as_ref()
                                && matches!(m.window.size, WindowSize::Auto)
                        }),
                    _ => false,
                };

                let content = match &mut self.mode {
                    LauncherMode::InlinePlugin { view, .. } => {
                        let plugin_id = view.plugin_id().as_ref().to_string();
                        let result = catch_unwind(AssertUnwindSafe(|| view.render(window, cx)));
                        match result {
                            Ok(element) => element,
                            Err(error) => {
                                tracing::error!(
                                    plugin_id = %plugin_id,
                                    error = %qingqi_plugin::plugin::panic_message(error),
                                    "plugin panicked while rendering inline view"
                                );
                                div()
                                    .size_full()
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .text_color(muted_fg)
                                    .child("插件渲染出错")
                                    .into_any_element()
                            }
                        }
                    }
                    _ => div().into_any_element(),
                };

                let container = div()
                    .id("launcher-inline-plugin")
                    .w_full()
                    .overflow_hidden();

                launcher.child(if use_auto_height {
                    container
                        .min_h(px(EMPTY_RESULTS_HEIGHT))
                        .max_h(px(RESULTS_MAX_HEIGHT))
                        .child(content)
                } else {
                    container.h(px(RESULTS_MAX_HEIGHT)).child(content)
                })
            })
            .when(!search_mode && !inline_mode, |launcher| {
                launcher.child(plugin_list(
                    handle.clone(),
                    self.plugin_list_scroll.clone(),
                    list_items,
                    list_selected,
                    query,
                    muted_fg,
                ))
            })
    }
}

fn plugin_list(
    handle: Option<Entity<Launcher>>,
    scroll: UniformListScrollHandle,
    items: Rc<Vec<PluginListItem>>,
    selected: usize,
    query: String,
    muted_foreground: gpui::Hsla,
) -> impl IntoElement {
    let count = items.len();
    if count == 0 {
        return div()
            .id("launcher-plugin-list-empty")
            .relative()
            .w_full()
            .h(px(Launcher::results_height_for_count(0)))
            .max_h(px(RESULTS_MAX_HEIGHT))
            .overflow_hidden()
            .child(
                div()
                    .w_full()
                    .h(px(EMPTY_RESULTS_HEIGHT))
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(px(13.0))
                    .text_color(muted_foreground)
                    .child(if query.trim().is_empty() {
                        "暂无内容"
                    } else {
                        "暂无匹配结果"
                    }),
            )
            .into_any_element();
    }
    let Some(list_handle) = handle.clone() else {
        return div()
            .relative()
            .w_full()
            .h(px(Launcher::results_height_for_count(0)))
            .max_h(px(RESULTS_MAX_HEIGHT))
            .overflow_hidden()
            .child(
                div()
                    .w_full()
                    .h(px(EMPTY_RESULTS_HEIGHT))
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(px(13.0))
                    .text_color(muted_foreground)
                    .child("启动器尚未完成初始化"),
            )
            .into_any_element();
    };
    div()
        .relative()
        .h(px(Launcher::results_height_for_count(count)))
        .max_h(px(RESULTS_MAX_HEIGHT))
        .child(
            uniform_list("launcher-plugin-list", count, move |range, _window, lcx| {
                lcx.update_entity(&list_handle, |launcher, lcx| {
                    launcher.maybe_prefetch_plugin_items(range.end, lcx);
                });
                let t_closure = Theme::global(lcx);
                range
                    .map(|idx| {
                        let item = items[idx].clone();
                        div()
                            .h(px(ROW_SLOT))
                            .flex_none()
                            .pb(px(ROW_GAP))
                            .child(plugin_list_row(
                                handle.clone(),
                                item,
                                idx == selected,
                                idx,
                                &t_closure,
                            ))
                    })
                    .collect::<Vec<_>>()
            })
            .track_scroll(scroll.clone())
            .size_full()
            .px(px(12.0))
            .pt(px(RESULTS_PADDING_TOP))
            .pb(px(RESULTS_PADDING_BOTTOM)),
        )
        .child(Scrollbar::vertical(&scroll))
        .into_any_element()
}

fn merge_plugin_list_items(items: &mut Rc<Vec<PluginListItem>>, next_items: Vec<PluginListItem>) {
    let mut merged = items.as_ref().clone();
    let mut seen = merged
        .iter()
        .map(|item| item.id.clone())
        .collect::<HashSet<_>>();

    for next_item in next_items {
        if let Some(existing) = merged.iter_mut().find(|item| item.id == next_item.id) {
            *existing = next_item;
        } else if seen.insert(next_item.id.clone()) {
            merged.push(next_item);
        }
    }

    *items = Rc::new(merged);
}

fn plugin_list_row(
    handle: Option<Entity<Launcher>>,
    item: PluginListItem,
    selected: bool,
    index: usize,
    t: &Theme,
) -> impl IntoElement {
    let dark = t.is_dark();
    let item_for_click = item.clone();
    let hover_bg = t.list_hover;
    let row_bg = if selected {
        hover_bg
    } else {
        gpui::hsla(0., 0., 0., 0.)
    };
    let title_color = t.foreground;
    let subtitle_color = t.muted_foreground;
    let icon_surface = if dark {
        theme::rgba_with_alpha(t.muted.into(), 0.03)
    } else {
        theme::rgba_with_alpha(t.list.into(), 0.78)
    };
    let icon_border = theme::rgba_with_alpha(t.border.into(), if dark { 0.04 } else { 0.72 });

    let hover_handle = handle.clone();
    let click_handle = handle;

    div()
        .id(("launcher-plugin-row", index))
        .h(px(ROW_HEIGHT))
        .flex_none()
        .w_full()
        .px(px(14.0))
        .rounded(px(12.0))
        .bg(row_bg)
        .cursor_pointer()
        .on_hover(move |is_hovered, _window, cx| {
            if *is_hovered {
                if let Some(ref handle) = hover_handle {
                    let _ = cx.update_entity(handle, |launcher, entity_cx| {
                        if let LauncherMode::ListPlugin { selected, .. } = &mut launcher.mode {
                            *selected = index;
                        }
                        entity_cx.notify();
                    });
                }
            }
        })
        .on_click(move |_, window, cx| {
            let Some(ref handle) = click_handle else {
                return;
            };
            cx.update_entity(handle, |launcher: &mut Launcher, entity_cx| {
                if let LauncherMode::ListPlugin {
                    view,
                    items,
                    selected,
                    ..
                } = &mut launcher.mode
                {
                    if let Some(index) = items.iter().position(|row| row.id == item_for_click.id) {
                        *selected = index;
                    }
                    if item_for_click.enabled {
                        launcher
                            .plugin_manager
                            .lock()
                            .unwrap_or_else(|e| {
                                tracing::error!("plugin manager poisoned, recovering");
                                e.into_inner()
                            })
                            .record_usage_key_background(
                                plugin_list_usage_key(&item_for_click).to_string(),
                                entity_cx,
                            );
                        view.on_list_item_selected(&item_for_click.id, entity_cx);
                        launcher.close_window(window, entity_cx);
                    }
                }
            });
        })
        .flex()
        .items_center()
        .gap(px(12.0))
        .child({
            let icon = item.icon.clone();
            div()
                .size(px(36.0))
                .flex_none()
                .rounded(px(10.0))
                .bg(icon_surface)
                .border_1()
                .border_color(icon_border)
                .flex()
                .items_center()
                .justify_center()
                .child(if icon.is_empty() {
                    div()
                        .text_size(px(15.0))
                        .font_weight(gpui::FontWeight::SEMIBOLD)
                        .text_color(t.foreground)
                        .child("↗")
                        .into_any_element()
                } else {
                    ui::icon_element(icon.as_str(), t.foreground.into(), 28.0).into_any_element()
                })
                .into_any_element()
        })
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .flex()
                .flex_col()
                .gap(px(2.0))
                .child(
                    div()
                        .text_size(px(14.0))
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .text_color(title_color)
                        .line_height(px(20.0))
                        .child(item.title.clone()),
                )
                .child(
                    div()
                        .text_size(px(12.0))
                        .line_height(px(17.0))
                        .text_color(subtitle_color)
                        .child(item.subtitle.clone()),
                ),
        )
}

fn plugin_list_usage_key(item: &PluginListItem) -> &str {
    if item.usage_key.is_empty() {
        &item.id
    } else {
        &item.usage_key
    }
}

fn visible_start_for_selection(selected: usize) -> usize {
    selected / VISIBLE_ROWS * VISIBLE_ROWS
}

fn scroll_selection_into_view(
    selected: usize,
    len: usize,
    visible_start: &mut usize,
    scroll_handle: &UniformListScrollHandle,
) {
    let visible_end = (*visible_start + VISIBLE_ROWS).min(len);
    if selected < *visible_start {
        *visible_start = selected;
        scroll_handle.scroll_to_item(selected, ScrollStrategy::Top);
    } else if selected >= visible_end {
        *visible_start = selected.saturating_sub(VISIBLE_ROWS - 1);
        scroll_handle.scroll_to_item(selected, ScrollStrategy::Bottom);
    }
}

fn result_row(
    handle: Option<Entity<Launcher>>,
    item: Command,
    selected: bool,
    index: usize,
    t: &Theme,
) -> impl IntoElement {
    let dark = t.is_dark();
    let item_for_click = item.clone();
    let hover_bg = t.list_hover;

    // 选中时轻量效果 = 当前 hover 的灰底
    let row_bg = if selected {
        hover_bg
    } else {
        gpui::hsla(0., 0., 0., 0.)
    };
    // 图标表面/边框在选中时不变
    let icon_surface = if dark {
        theme::rgba_with_alpha(t.muted.into(), 0.03)
    } else {
        theme::rgba_with_alpha(t.list.into(), 0.78)
    };
    let icon_border = theme::rgba_with_alpha(t.border.into(), if dark { 0.04 } else { 0.72 });

    let (badge_label, badge_bg, badge_fg) = result_badge(&item, t);

    let title_color = t.foreground;
    let subtitle_color = t.muted_foreground;

    let hover_handle = handle.clone();
    let click_handle = handle;

    div()
        .id(("launcher-row", index))
        .h(px(ROW_HEIGHT))
        .flex_none()
        .w_full()
        .px(px(14.0))
        .rounded(px(12.0))
        .bg(row_bg)
        .cursor_pointer()
        .on_hover(move |is_hovered, _window, cx| {
            if *is_hovered {
                if let Some(ref handle) = hover_handle {
                    let _ = cx.update_entity(handle, |launcher, entity_cx| {
                        launcher.selected = index;
                        entity_cx.notify();
                    });
                }
            }
        })
        .on_click(move |_, window, cx| {
            let Some(ref handle) = click_handle else {
                return;
            };
            cx.update_entity(handle, |launcher, entity_cx| {
                if let Some(index) = launcher
                    .results
                    .iter()
                    .position(|row| row.id == item_for_click.id)
                {
                    launcher.selected = index;
                }
                let trace =
                    PluginOpenTrace::new(PLUGIN_OPEN_TRACE_ID.fetch_add(1, Ordering::Relaxed));
                launcher.open_command(item_for_click.clone(), window, entity_cx, trace);
                entity_cx.notify();
            });
        })
        .flex()
        .items_center()
        .gap(px(12.0))
        .child(launcher_icon(
            &item,
            icon_surface,
            icon_border,
            launcher_icon_tint(&item.plugin_id, t),
        ))
        .child(
            div()
                .flex_1()
                .min_w(px(0.0))
                .flex()
                .flex_col()
                .gap(px(2.0))
                .child(
                    div()
                        .text_size(px(14.0))
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .text_color(title_color)
                        .line_height(px(20.0))
                        .child(item.title.clone()),
                )
                .child(
                    div()
                        .text_size(px(12.0))
                        .line_height(px(17.0))
                        .text_color(subtitle_color)
                        .child(item.subtitle.clone()),
                ),
        )
        .when(!badge_label.is_empty(), |row| {
            row.child(
                div()
                    .h(px(22.0))
                    .px(px(12.0))
                    .rounded(px(20.0))
                    .bg(badge_bg)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_size(px(11.0))
                    .text_color(badge_fg)
                    .child(badge_label),
            )
        })
}

fn launcher_icon(
    item: &Command,
    surface: gpui::Hsla,
    border: gpui::Hsla,
    tint: gpui::Rgba,
) -> impl IntoElement {
    let icon = item.icon.clone();
    let label = launcher_icon_label(item);

    div()
        .size(px(36.0))
        .flex_none()
        .rounded(px(10.0))
        .bg(surface)
        .border_1()
        .border_color(border)
        .flex()
        .items_center()
        .justify_center()
        .child({
            if icon.is_empty() {
                div()
                    .text_size(px(10.0))
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .text_color(tint)
                    .child(label)
                    .into_any_element()
            } else {
                qingqi_ui::ui::icon_element(&icon, tint, 28.0)
                    .into_any_element()
            }
        })
}

fn launcher_icon_tint(plugin_id: &str, t: &Theme) -> gpui::Rgba {
    let dark = t.is_dark();
    if dark {
        match plugin_id {
            "api-debugger" => gpui::rgb(0xc8b8ff),
            "clipboard" => gpui::rgb(0x88dd88),
            "http-capture" => gpui::rgb(0xff8888),
            "image-compress" => gpui::rgb(0xffcc44),
            "json-parser" => gpui::rgb(0xaaccff),
            "ftp-sftp-ssh-client" => gpui::rgb(0x88ddff),
            "system-settings" => gpui::rgb(0xaaccff),
            _ => t.blue.into(),
        }
    } else {
        match plugin_id {
            "api-debugger" => gpui::rgb(0x6b4fcf),
            "clipboard" => gpui::rgb(0x55aa55),
            "http-capture" => gpui::rgb(0xcc6666),
            "image-compress" => gpui::rgb(0xccaa33),
            "json-parser" => gpui::rgb(0x6688cc),
            "ftp-sftp-ssh-client" => gpui::rgb(0x5599cc),
            "system-settings" => gpui::rgb(0x6688cc),
            _ => t.blue.into(),
        }
    }
}

fn launcher_icon_label(item: &Command) -> &'static str {
    match item.plugin_id.as_str() {
        "api-debugger" => "API",
        "app-launcher" => "↗",
        "clipboard" => "⌘",
        "download-manager" => "↓",
        "ftp-sftp-ssh-client" => "FTP",
        "gpui-demo" => "GP",
        "http-capture" => "HTTP",
        "image-compress" => "IMG",
        "json-parser" => "{}",
        "qr-code" => "QR",
        "quick-launch" => "⚡",
        "system-settings" => "SET",
        "about" => "i",
        _ => "•",
    }
}

fn log_launcher_step(
    plugin_id: &str,
    step: &'static str,
    started: Instant,
    trace: Option<PluginOpenTrace>,
) {
    let duration_ms = started.elapsed().as_millis() as u64;
    if duration_ms < 50 {
        tracing::debug!(
            plugin_id,
            step,
            duration_ms,
            trace_id = trace.map(|trace| trace.id),
            "launcher plugin step"
        );
    } else {
        tracing::warn!(
            plugin_id,
            step,
            duration_ms,
            trace_id = trace.map(|trace| trace.id),
            "slow launcher plugin step"
        );
    }
}

fn log_launcher_enter_started(
    plugin_id: &str,
    trace: PluginOpenTrace,
    mode: &'static str,
    item_title: Option<&str>,
) {
    tracing::debug!(
        plugin_id,
        trace_id = trace.id,
        mode,
        item_title,
        "plugin enter started"
    );
}

fn log_launcher_total(plugin_id: &str, trace: PluginOpenTrace) {
    let duration_ms = trace.started.elapsed().as_millis() as u64;
    if duration_ms < 50 {
        tracing::debug!(
            plugin_id,
            trace_id = trace.id,
            duration_ms,
            "plugin enter total"
        );
    } else {
        tracing::warn!(
            plugin_id,
            trace_id = trace.id,
            duration_ms,
            "slow plugin enter total"
        );
    }
}

fn log_slow_launcher_interaction(step: &'static str, started: Instant, fields: &[(&str, String)]) {
    let duration_ms = started.elapsed().as_millis() as u64;
    if duration_ms >= 16 {
        tracing::warn!(step, duration_ms, ?fields, "slow launcher interaction");
    }
}

fn result_badge(item: &Command, t: &Theme) -> (String, gpui::Hsla, gpui::Hsla) {
    let dark = t.is_dark();
    let tag_bg = t.muted;
    let tag_fg = t.muted_foreground;

    match item.kind {
        CommandKind::App => (String::from("应用"), tag_bg, tag_fg),
        CommandKind::DynamicAction => (
            String::from("动作"),
            theme::rgba_with_alpha(t.blue.into(), if dark { 0.12 } else { 0.08 }),
            t.blue,
        ),
        CommandKind::Plugin => match item.plugin_id.as_str() {
            "system-settings" => (String::from("系统"), tag_bg, tag_fg),
            "about" => (String::from("关于"), tag_bg, tag_fg),
            _ => (String::from("工具"), tag_bg, tag_fg),
        },
    }
}
