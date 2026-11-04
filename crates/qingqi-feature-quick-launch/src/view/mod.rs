use std::{collections::HashMap, sync::Arc};

use gpui::{
    App, AppContext, Context, Entity, Focusable, InteractiveElement, IntoElement, KeyDownEvent,
    ParentElement, Pixels, Point, Render, ScrollStrategy, StatefulInteractiveElement, Styled,
    Subscription, Task, UniformListScrollHandle, Window, div, hsla, point, px, uniform_list,
};

use crate::{
    model::{
        ActionKind, FeedbackMode, QuickAction, QuickActionDraft, QuickRun, RunStatus, ScriptSource,
        ScriptType,
    },
    parameters::{join_shell_words, split_shell_words},
    service::{QuickLaunchService, RunSummary},
};
use qingqi_ui::components::input::InputState;
use qingqi_ui::components::theme::Theme;
use qingqi_ui::ui::{self};

/// Pre-computed theme colors used for uniform_list rows (must be Copy/'static for lifetime compatibility)
#[derive(Clone, Copy)]
struct RowTheme {
    hover_bg: gpui::Hsla,
    bg_surface: gpui::Hsla,
    border: gpui::Hsla,
    bg_subtle: gpui::Hsla,
    text_secondary: gpui::Hsla,
    accent: gpui::Rgba,
    success: gpui::Rgba,
    warning: gpui::Rgba,
    danger: gpui::Rgba,
    primary: gpui::Hsla,
    background: gpui::Hsla,
    is_dark: bool,
}

impl RowTheme {
    fn from_app(cx: &App) -> Self {
        let theme = Theme::global(cx);
        Self {
            hover_bg: ui::row_hover(cx),
            bg_surface: ui::bg_surface(cx),
            border: ui::border_light(cx),
            bg_subtle: ui::bg_subtle(cx),
            text_secondary: ui::text_secondary(cx),
            accent: ui::accent_color(qingqi_plugin::plugin_spec::PluginAccent::Blue),
            success: gpui::Rgba::from(ui::success(cx)),
            warning: gpui::Rgba::from(ui::warning(cx)),
            danger: gpui::Rgba::from(ui::danger(cx)),
            primary: theme.primary,
            background: theme.background,
            is_dark: theme.is_dark(),
        }
    }
}

const HISTORY_LIMIT: usize = 8;

#[derive(Clone)]
struct PendingParameterField {
    name: String,
    input: Option<Entity<InputState>>,
}

#[derive(Clone)]
struct PendingExecution {
    action_id: i64,
    action_name: String,
    fields: Vec<PendingParameterField>,
}

#[derive(Clone)]
struct HistorySheetState {
    action_id: i64,
    action_name: String,
    runs: Vec<QuickRun>,
}

#[derive(Clone)]
struct ResultSheetState {
    action_name: String,
    run: QuickRun,
}

#[derive(Clone)]
struct ActionMenuState {
    action: QuickAction,
    position: Point<Pixels>,
}

#[derive(Clone)]
struct DeleteConfirmState {
    action_id: i64,
    action_name: String,
}

#[derive(Clone, Copy)]
enum ActionEditorMode {
    Create,
    Edit(i64),
}

#[derive(Clone)]
struct ActionEditorState {
    mode: ActionEditorMode,
    name_input: Entity<InputState>,
    description_input: Entity<InputState>,
    target_input: Entity<InputState>,
    args_input: Entity<InputState>,
    cwd_input: Entity<InputState>,
    interpreter_input: Entity<InputState>,
    env_input: Entity<InputState>,
    keywords_input: Entity<InputState>,
    prefixes_input: Entity<InputState>,
    icon_input: Entity<InputState>,
    timeout_input: Entity<InputState>,
    kind: ActionKind,
    script_type: ScriptType,
    script_source: ScriptSource,
    feedback_mode: FeedbackMode,
    enabled: bool,
}

#[derive(Clone, Copy)]
enum FocusTarget {
    Query,
    Pending(usize),
    EditorName,
}

pub struct QuickLaunchView {
    service: Arc<QuickLaunchService>,
    query_input: Option<Entity<InputState>>,
    actions: Vec<QuickAction>,
    running_action_ids: Vec<i64>,
    latest_run_summaries: HashMap<i64, RunSummary>,
    query: String,
    selected: usize,
    notice: Option<String>,
    pending: Option<PendingExecution>,
    history: Option<HistorySheetState>,
    result: Option<ResultSheetState>,
    action_menu: Option<ActionMenuState>,
    delete_confirm: Option<DeleteConfirmState>,
    editor: Option<ActionEditorState>,
    focus_target: Option<FocusTarget>,
    last_runtime_revision: u64,
    loading: bool,
    reload_generation: u64,
    pending_selected_action_id: Option<i64>,
    reload_task: Option<Task<()>>,
    history_task: Option<Task<()>>,
    action_task: Option<Task<()>>,
    list_scroll: UniformListScrollHandle,
    subscriptions: Vec<Subscription>,
}

impl QuickLaunchView {
    pub fn new(service: Arc<QuickLaunchService>, cx: &mut Context<Self>) -> Self {
        let snapshot = service.runtime_snapshot();
        let mut this = Self {
            service,
            query_input: None,
            actions: Vec::new(),
            running_action_ids: snapshot.running_action_ids,
            latest_run_summaries: HashMap::new(),
            query: String::new(),
            selected: 0,
            notice: None,
            pending: None,
            history: None,
            result: None,
            action_menu: None,
            delete_confirm: None,
            editor: None,
            focus_target: Some(FocusTarget::Query),
            last_runtime_revision: snapshot.revision,
            loading: false,
            reload_generation: 0,
            pending_selected_action_id: None,
            reload_task: None,
            history_task: None,
            action_task: None,
            list_scroll: UniformListScrollHandle::new(),
            subscriptions: Vec::new(),
        };
        this.reload_actions(cx);
        this
    }

    fn observe_query_input(&mut self, cx: &mut Context<Self>) {
        if !self.subscriptions.is_empty() {
            return;
        }
        let Some(query_input) = self.query_input.clone() else {
            return;
        };
        let subscription = cx.observe(&query_input, |view, _, cx| {
            view.sync_query(cx);
        });
        self.subscriptions.push(subscription);
    }

    fn sync_query(&mut self, cx: &mut Context<Self>) {
        let Some(query_input) = self.query_input.as_ref() else {
            return;
        };
        self.query = query_input.read(cx).value().to_string();
        self.selected = 0;
        self.notice = None;
        self.pending_selected_action_id = None;
        self.reload_actions(cx);
    }

    fn ensure_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.query_input.is_none() {
            let query = self.query.clone();
            let input = cx.new(|cx| {
                let mut input = InputState::new(window, cx);
                input.set_placeholder("搜索动作", window, cx);
                input.reset_value(query, cx);
                input
            });
            self.query_input = Some(input);
        }

        if let Some(pending) = self.pending.as_mut() {
            for field in &mut pending.fields {
                if field.input.is_none() {
                    let placeholder = format!("输入 {}", field.name);
                    field.input = Some(sheet_input(window, cx, placeholder, ""));
                }
            }
        }
    }

    fn reload_actions(&mut self, cx: &mut Context<Self>) {
        self.loading = true;
        self.reload_generation = self.reload_generation.wrapping_add(1);
        let generation = self.reload_generation;
        let query = self.query.clone();
        let service = Arc::clone(&self.service);

        self.reload_task = Some(cx.spawn(async move |view, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let actions = service.list_actions(&query, None)?;
                    let ids: Vec<i64> = actions.iter().map(|action| action.id).collect();
                    let latest_run_summaries =
                        service.latest_run_summaries(&ids).unwrap_or_default();
                    anyhow::Ok((actions, latest_run_summaries))
                })
                .await;

            let _ = view.update(async_cx, |view, cx| {
                if view.reload_generation != generation {
                    return;
                }
                view.loading = false;
                match result {
                    Ok((actions, latest_run_summaries)) => {
                        view.actions = actions;
                        view.latest_run_summaries = latest_run_summaries;
                        if let Some(action_id) = view.pending_selected_action_id.take() {
                            view.select_action_id(action_id);
                        } else {
                            view.selected = view.selected.min(view.actions.len().saturating_sub(1));
                        }
                    }
                    Err(error) => {
                        view.actions.clear();
                        view.latest_run_summaries.clear();
                        view.selected = 0;
                        view.notice = Some(format!("读取动作失败: {error}"));
                    }
                }
                cx.notify();
            });
        }));
    }

    fn move_selection(&mut self, delta: isize, cx: &mut Context<Self>) {
        if self.actions.is_empty() {
            self.selected = 0;
            cx.notify();
            return;
        }

        let len = self.actions.len() as isize;
        self.selected = (self.selected as isize + delta).clamp(0, len - 1) as usize;
        self.list_scroll
            .scroll_to_item(self.selected, ScrollStrategy::Top);
        self.notice = None;
        cx.notify();
    }

    fn select(&mut self, index: usize, cx: &mut Context<Self>) {
        self.selected = index.min(self.actions.len().saturating_sub(1));
        self.notice = None;
        cx.notify();
    }

    fn selected_action(&self) -> Option<QuickAction> {
        self.actions.get(self.selected).cloned()
    }

    fn run_selected(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("没有可执行的动作"));
            cx.notify();
            return;
        };
        self.run_action(action, cx);
    }

    fn run_action(&mut self, action: QuickAction, cx: &mut Context<Self>) {
        self.notice = Some(format!("正在准备执行 {}", action.name));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let action_for_task = action.clone();
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    let specs = service.required_parameters(action_for_task.id)?;
                    if !specs.is_empty() {
                        anyhow::Ok((Some(specs), None))
                    } else {
                        let message = service.start_action(action_for_task.id)?;
                        anyhow::Ok((None, Some(message)))
                    }
                })
                .await;

            let _ = view.update(async_cx, |view, cx| match result {
                Ok((Some(specs), _)) => view.open_pending(action.clone(), specs, cx),
                Ok((None, Some(message))) => {
                    view.notice = Some(message);
                    cx.notify();
                }
                Ok(_) => {}
                Err(error) => {
                    view.notice = Some(format!("执行失败: {error}"));
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    fn rerun_action_by_id(&mut self, action_id: i64, cx: &mut Context<Self>) {
        if let Some(action) = self.actions.iter().find(|a| a.id == action_id).cloned() {
            self.run_action(action, cx);
        } else {
            self.notice = Some(format!("动作 {action_id} 不存在或已被删除"));
            cx.notify();
        }
    }

    fn stop_selected(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("没有可停止的动作"));
            cx.notify();
            return;
        };
        self.stop_action(action.id, cx);
    }

    fn stop_action(&mut self, action_id: i64, cx: &mut Context<Self>) {
        self.notice = Some(String::from("正在请求停止..."));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move { service.stop_action(action_id) })
                .await;
            let _ = view.update(async_cx, |view, cx| {
                view.notice = Some(result.unwrap_or_else(|error| format!("停止失败: {error}")));
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn open_selected_history(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可查看历史的动作"));
            cx.notify();
            return;
        };
        self.open_history(action, cx);
    }

    fn open_history(&mut self, action: QuickAction, cx: &mut Context<Self>) {
        self.notice = Some(format!("正在加载 {} 的最近记录...", action.name));
        let service = Arc::clone(&self.service);
        self.history_task = Some(cx.spawn(async move |view, async_cx| {
            let action_for_task = action.clone();
            let result = async_cx
                .background_executor()
                .spawn(async move { service.list_runs(action_for_task.id, HISTORY_LIMIT) })
                .await;
            let _ = view.update(async_cx, |view, cx| {
                match result {
                    Ok(runs) => {
                        view.history = Some(HistorySheetState {
                            action_id: action.id,
                            action_name: action.name.clone(),
                            runs,
                        });
                        view.notice = Some(format!("已加载 {} 的最近记录", action.name));
                    }
                    Err(error) => {
                        view.history = None;
                        view.notice = Some(format!("读取历史失败: {error}"));
                    }
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn open_create_editor(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.editor = Some(build_editor_state(None, window, cx));
        self.pending = None;
        self.history = None;
        self.result = None;
        self.action_menu = None;
        self.delete_confirm = None;
        self.notice = Some(String::from("新建动作"));
        self.focus_target = Some(FocusTarget::EditorName);
        cx.notify();
    }

    fn open_selected_editor(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可编辑的动作"));
            cx.notify();
            return;
        };
        self.open_edit_editor(action, window, cx);
    }

    fn open_edit_editor(
        &mut self,
        action: QuickAction,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.editor = Some(build_editor_state(Some(action.clone()), window, cx));
        self.pending = None;
        self.history = None;
        self.result = None;
        self.action_menu = None;
        self.delete_confirm = None;
        self.notice = Some(format!("编辑 {}", action.name));
        self.focus_target = Some(FocusTarget::EditorName);
        cx.notify();
    }

    fn close_editor(&mut self, cx: &mut Context<Self>) {
        self.editor = None;
        if self.pending.is_none() && self.history.is_none() && self.result.is_none() {
            self.focus_target = Some(FocusTarget::Query);
        }
        cx.notify();
    }

    fn open_action_menu(
        &mut self,
        action: QuickAction,
        position: Point<Pixels>,
        cx: &mut Context<Self>,
    ) {
        self.select_action_id(action.id);
        self.action_menu = Some(ActionMenuState { action, position });
        self.delete_confirm = None;
        self.notice = None;
        cx.notify();
    }

    fn close_action_menu(&mut self, cx: &mut Context<Self>) {
        self.action_menu = None;
        cx.notify();
    }

    fn open_delete_confirm(&mut self, action_id: i64, action_name: String, cx: &mut Context<Self>) {
        self.action_menu = None;
        self.delete_confirm = Some(DeleteConfirmState {
            action_id,
            action_name,
        });
        cx.notify();
    }

    fn close_delete_confirm(&mut self, cx: &mut Context<Self>) {
        self.delete_confirm = None;
        cx.notify();
    }

    fn set_editor_kind(&mut self, kind: ActionKind, cx: &mut Context<Self>) {
        if let Some(editor) = self.editor.as_mut() {
            editor.kind = kind;
        }
        cx.notify();
    }

    fn set_editor_script_type(&mut self, script_type: ScriptType, cx: &mut Context<Self>) {
        if let Some(editor) = self.editor.as_mut() {
            editor.script_type = script_type;
        }
        cx.notify();
    }

    fn set_editor_script_source(&mut self, script_source: ScriptSource, cx: &mut Context<Self>) {
        if let Some(editor) = self.editor.as_mut() {
            editor.script_source = script_source;
        }
        cx.notify();
    }

    fn set_editor_feedback_mode(&mut self, mode: FeedbackMode, cx: &mut Context<Self>) {
        if let Some(editor) = self.editor.as_mut() {
            editor.feedback_mode = mode;
        }
        cx.notify();
    }

    fn toggle_editor_enabled(&mut self, cx: &mut Context<Self>) {
        if let Some(editor) = self.editor.as_mut() {
            editor.enabled = !editor.enabled;
        }
        cx.notify();
    }

    fn pick_editor_target(&mut self, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.as_ref() else {
            return;
        };
        let prompt = match editor.kind {
            ActionKind::Script => match editor.script_source {
                ScriptSource::Path => "选择脚本文件",
                ScriptSource::Inline => return,
            },
            ActionKind::OpenPath => "选择目标路径",
            ActionKind::OpenUrl => return,
        };

        match qingqi_platform::shell::choose_file(prompt) {
            Ok(Some(path)) => {
                if let Some(editor) = self.editor.as_mut() {
                    editor.target_input.update(cx, |input, input_cx| {
                        input.reset_value(path.display().to_string(), input_cx);
                    });
                }
                self.notice = Some(format!("已选择 {}", path.display()));
            }
            Ok(None) => {
                self.notice = Some(String::from("已取消选择"));
            }
            Err(error) => {
                self.notice = Some(format!("选择失败: {error}"));
            }
        }
        cx.notify();
    }

    fn pick_editor_cwd(&mut self, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.as_mut() else {
            return;
        };

        match qingqi_platform::shell::choose_directory("选择工作目录") {
            Ok(Some(path)) => {
                editor.cwd_input.update(cx, |input, input_cx| {
                    input.reset_value(path.display().to_string(), input_cx);
                });
                self.notice = Some(format!("已选择目录 {}", path.display()));
            }
            Ok(None) => {
                self.notice = Some(String::from("已取消选择"));
            }
            Err(error) => {
                self.notice = Some(format!("选择目录失败: {error}"));
            }
        }
        cx.notify();
    }

    fn save_editor(&mut self, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.clone() else {
            return;
        };
        let draft = match self.collect_editor_draft(cx) {
            Ok(draft) => draft,
            Err(error) => {
                self.notice = Some(format!("保存失败: {error}"));
                cx.notify();
                return;
            }
        };

        self.notice = Some(String::from("正在保存动作..."));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let mode = editor.mode;
            let draft_for_task = draft.clone();
            let result = async_cx
                .background_executor()
                .spawn(async move {
                    match mode {
                        ActionEditorMode::Create => service.create_action(draft_for_task),
                        ActionEditorMode::Edit(action_id) => {
                            service.update_action(action_id, draft_for_task)
                        }
                    }
                })
                .await;
            let _ = view.update(async_cx, |view, cx| match result {
                Ok(action) => {
                    view.editor = None;
                    view.notice = Some(match mode {
                        ActionEditorMode::Create => format!("已创建动作 {}", action.name),
                        ActionEditorMode::Edit(_) => format!("已保存动作 {}", action.name),
                    });
                    view.focus_target = Some(FocusTarget::Query);
                    view.pending_selected_action_id = Some(action.id);
                    view.reload_actions(cx);
                }
                Err(error) => {
                    view.notice = Some(format!("保存失败: {error}"));
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    fn duplicate_selected(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可复制的动作"));
            cx.notify();
            return;
        };
        self.duplicate_action(action, cx);
    }

    fn duplicate_action(&mut self, action: QuickAction, cx: &mut Context<Self>) {
        self.notice = Some(format!("正在复制 {}...", action.name));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move { service.duplicate_action(action.id) })
                .await;
            let _ = view.update(async_cx, |view, cx| match result {
                Ok(created) => {
                    view.action_menu = None;
                    view.notice = Some(format!("已复制为 {}", created.name));
                    view.pending_selected_action_id = Some(created.id);
                    view.reload_actions(cx);
                }
                Err(error) => {
                    view.notice = Some(format!("复制失败: {error}"));
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    fn toggle_selected_enabled(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可切换的动作"));
            cx.notify();
            return;
        };
        let enabled = !action.enabled;
        self.set_action_enabled(action, enabled, cx);
    }

    fn set_action_enabled(&mut self, action: QuickAction, enabled: bool, cx: &mut Context<Self>) {
        self.notice = Some(format!("正在更新 {}...", action.name));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move { service.set_action_enabled(action.id, enabled) })
                .await;
            let _ = view.update(async_cx, |view, cx| match result {
                Ok(updated) => {
                    view.action_menu = None;
                    view.notice = Some(if updated.enabled {
                        format!("已启用 {}", updated.name)
                    } else {
                        format!("已停用 {}", updated.name)
                    });
                    view.pending_selected_action_id = Some(updated.id);
                    view.reload_actions(cx);
                }
                Err(error) => {
                    view.notice = Some(format!("切换失败: {error}"));
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    fn delete_selected(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可删除的动作"));
            cx.notify();
            return;
        };
        self.request_delete_action(action, cx);
    }

    fn request_delete_action(&mut self, action: QuickAction, cx: &mut Context<Self>) {
        self.select_action_id(action.id);
        self.open_delete_confirm(action.id, action.name.clone(), cx);
    }

    fn open_action_history(&mut self, action: QuickAction, cx: &mut Context<Self>) {
        self.action_menu = None;
        self.open_history(action, cx);
    }

    fn confirm_delete_action(&mut self, action_id: i64, cx: &mut Context<Self>) {
        let deleted_index = self
            .actions
            .iter()
            .position(|action| action.id == action_id);

        self.notice = Some(String::from("正在删除动作..."));
        let service = Arc::clone(&self.service);
        self.action_task = Some(cx.spawn(async move |view, async_cx| {
            let result = async_cx
                .background_executor()
                .spawn(async move { service.delete_action(action_id) })
                .await;
            let _ = view.update(async_cx, |view, cx| match result {
                Ok(message) => {
                    view.delete_confirm = None;
                    if view
                        .history
                        .as_ref()
                        .map(|history| history.action_id == action_id)
                        .unwrap_or(false)
                    {
                        view.history = None;
                    }
                    if let Some(index) = deleted_index {
                        view.selected = index.min(view.actions.len().saturating_sub(1));
                    }
                    view.pending_selected_action_id = None;
                    view.notice = Some(message);
                    view.reload_actions(cx);
                }
                Err(error) => {
                    view.notice = Some(format!("删除失败: {error}"));
                    cx.notify();
                }
            });
        }));
        cx.notify();
    }

    fn open_selected_result(&mut self, cx: &mut Context<Self>) {
        let Some(action) = self.selected_action() else {
            self.notice = Some(String::from("当前没有可查看的结果"));
            cx.notify();
            return;
        };
        self.open_latest_result(action.id, action.name.clone(), cx);
    }

    fn open_latest_result(&mut self, action_id: i64, action_name: String, cx: &mut Context<Self>) {
        self.notice = Some(format!("正在读取 {action_name} 的最新结果..."));
        let service = Arc::clone(&self.service);
        self.history_task = Some(cx.spawn(async move |view, async_cx| {
            let action_name_for_task = action_name.clone();
            let result = async_cx
                .background_executor()
                .spawn(async move { service.list_runs(action_id, 1) })
                .await;
            let _ = view.update(async_cx, |view, cx| {
                match result {
                    Ok(runs) => {
                        if let Some(run) = runs.into_iter().next() {
                            view.open_result(action_name.clone(), run, cx);
                        } else {
                            view.notice = Some(format!("{action_name} 还没有运行记录"));
                            cx.notify();
                        }
                    }
                    Err(error) => {
                        view.notice = Some(format!("读取最新结果失败: {error}"));
                        cx.notify();
                    }
                }
                let _ = action_name_for_task;
            });
        }));
    }

    fn set_result(&mut self, action_name: String, run: QuickRun) {
        self.result = Some(ResultSheetState { action_name, run });
    }

    fn open_result(&mut self, action_name: String, run: QuickRun, cx: &mut Context<Self>) {
        self.set_result(action_name, run);
        self.notice = Some(String::from("已打开结果详情"));
        cx.notify();
    }

    fn refresh_history_panel(&mut self, cx: &mut Context<Self>) {
        let Some(history) = self.history.clone() else {
            return;
        };
        self.notice = Some(String::from("正在刷新运行历史..."));
        let service = Arc::clone(&self.service);
        self.history_task = Some(cx.spawn(async move |view, async_cx| {
            let history_for_task = history.clone();
            let result = async_cx
                .background_executor()
                .spawn(async move { service.list_runs(history_for_task.action_id, HISTORY_LIMIT) })
                .await;
            let _ = view.update(async_cx, |view, cx| {
                match result {
                    Ok(runs) => {
                        view.history = Some(HistorySheetState { runs, ..history });
                        view.notice = Some(String::from("运行历史已刷新"));
                    }
                    Err(error) => {
                        view.notice = Some(format!("刷新历史失败: {error}"));
                    }
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn refresh_history_for(&mut self, action_id: i64) {
        let Some(history) = self.history.as_mut() else {
            return;
        };
        if history.action_id != action_id {
            return;
        }

        if let Ok(runs) = self.service.list_runs(action_id, HISTORY_LIMIT) {
            history.runs = runs;
        }
    }

    fn sync_runtime_state(&mut self) {
        let snapshot = self.service.runtime_snapshot();
        if snapshot.revision == self.last_runtime_revision {
            return;
        }

        if let Some(event) = snapshot.last_event.as_ref()
            && event.revision > self.last_runtime_revision
        {
            self.notice = Some(event.message.clone());
            self.refresh_history_for(event.action_id);
            if let Some(run) = event.run.clone()
                && (event.feedback_mode == FeedbackMode::Popup || run.status != RunStatus::Success)
            {
                self.set_result(event.action_name.clone(), run);
            }
            // Refresh the latest-run status for the affected action
            if let Some(run) = event.run.as_ref() {
                self.latest_run_summaries
                    .insert(run.action_id, RunSummary::from_run(run));
            }
        }

        self.running_action_ids = snapshot.running_action_ids;
        self.last_runtime_revision = snapshot.revision;
    }

    fn close_history(&mut self, cx: &mut Context<Self>) {
        self.history = None;
        if self.result.is_none() {
            self.focus_target = Some(FocusTarget::Query);
        }
        cx.notify();
    }

    fn close_result(&mut self, cx: &mut Context<Self>) {
        self.result = None;
        if self.pending.is_none() && self.history.is_none() {
            self.focus_target = Some(FocusTarget::Query);
        }
        cx.notify();
    }

    fn copy_result_stdout(&mut self, cx: &mut Context<Self>) {
        let Some(result) = self.result.as_ref() else {
            return;
        };
        if result.run.stdout.trim().is_empty() {
            self.notice = Some(String::from("stdout 为空"));
        } else {
            qingqi_platform::clipboard::write_text(cx, result.run.stdout.clone());
            self.notice = Some(String::from("已复制 stdout"));
        }
        cx.notify();
    }

    fn copy_result_stderr(&mut self, cx: &mut Context<Self>) {
        let Some(result) = self.result.as_ref() else {
            return;
        };
        if result.run.stderr.trim().is_empty() {
            self.notice = Some(String::from("stderr 为空"));
        } else {
            qingqi_platform::clipboard::write_text(cx, result.run.stderr.clone());
            self.notice = Some(String::from("已复制 stderr"));
        }
        cx.notify();
    }

    fn open_pending(
        &mut self,
        action: QuickAction,
        specs: Vec<crate::parameters::ParameterSpec>,
        cx: &mut Context<Self>,
    ) {
        let fields = specs
            .into_iter()
            .map(|spec| PendingParameterField {
                name: spec.name.clone(),
                input: None,
            })
            .collect::<Vec<_>>();
        let count = fields.len();

        self.pending = Some(PendingExecution {
            action_id: action.id,
            action_name: action.name.clone(),
            fields,
        });
        self.notice = Some(format!("{} 需要 {} 个参数", action.name, count));
        self.focus_target = Some(FocusTarget::Pending(0));
        cx.notify();
    }

    fn submit_pending(&mut self, cx: &mut Context<Self>) {
        let Some(pending) = self.pending.clone() else {
            return;
        };

        let mut values = HashMap::new();
        for field in &pending.fields {
            values.insert(
                field.name.clone(),
                field
                    .input
                    .as_ref()
                    .map(|input| input.read(cx).value().to_string())
                    .unwrap_or_default(),
            );
        }

        match self
            .service
            .start_action_with_values(pending.action_id, values)
        {
            Ok(message) => {
                self.notice = Some(message);
                self.pending = None;
                self.focus_target = Some(FocusTarget::Query);
            }
            Err(error) => {
                self.notice = Some(format!("执行失败: {error}"));
            }
        }
        cx.notify();
    }

    fn close_pending(&mut self, cx: &mut Context<Self>) {
        self.pending = None;
        self.focus_target = Some(FocusTarget::Query);
        cx.notify();
    }

    fn clear_query(&mut self, cx: &mut Context<Self>) {
        if let Some(query_input) = self.query_input.as_ref() {
            query_input.update(cx, |input, input_cx| input.reset_value("", input_cx));
        }
        self.query.clear();
        self.selected = 0;
        self.notice = None;
        self.pending_selected_action_id = None;
        self.reload_actions(cx);
        self.focus_target = Some(FocusTarget::Query);
        cx.notify();
    }

    fn collect_editor_draft(&self, cx: &App) -> anyhow::Result<QuickActionDraft> {
        let editor = self
            .editor
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("编辑器尚未打开"))?;
        let name = editor.name_input.read(cx).value().trim().to_string();
        let description = editor.description_input.read(cx).value().trim().to_string();
        let target = editor.target_input.read(cx).value().trim().to_string();
        let args = split_shell_words(editor.args_input.read(cx).value().as_ref())
            .map_err(|error| anyhow::anyhow!("运行参数格式错误: {error}"))?;
        let cwd = editor.cwd_input.read(cx).value().trim().to_string();
        let interpreter = editor.interpreter_input.read(cx).value().trim().to_string();
        let env = parse_env_lines(editor.env_input.read(cx).value().as_ref());
        let keywords = split_csv(editor.keywords_input.read(cx).value().as_ref());
        let prefixes = split_csv(editor.prefixes_input.read(cx).value().as_ref());
        let icon = editor.icon_input.read(cx).value().trim().to_string();
        let timeout_text = editor.timeout_input.read(cx).value().to_string();
        let timeout_sec = if timeout_text.trim().is_empty() {
            300
        } else {
            timeout_text
                .trim()
                .parse::<i64>()
                .map_err(|_| anyhow::anyhow!("超时必须是整数"))?
        };

        let mut draft = QuickActionDraft {
            name,
            description,
            kind: editor.kind,
            script_type: editor.script_type,
            script_source: editor.script_source,
            script_body: String::new(),
            interpreter,
            path: String::new(),
            url: String::new(),
            args,
            cwd,
            env,
            keywords,
            prefixes,
            icon,
            feedback_mode: editor.feedback_mode,
            timeout_sec,
            enabled: editor.enabled,
            sort_order: None,
        };

        match editor.kind {
            ActionKind::Script => match editor.script_source {
                ScriptSource::Inline => draft.script_body = target,
                ScriptSource::Path => draft.path = target,
            },
            ActionKind::OpenPath => draft.path = target,
            ActionKind::OpenUrl => draft.url = target,
        }

        Ok(draft)
    }

    fn select_action_id(&mut self, action_id: i64) {
        if let Some(index) = self
            .actions
            .iter()
            .position(|action| action.id == action_id)
        {
            self.selected = index;
        } else {
            self.selected = self.selected.min(self.actions.len().saturating_sub(1));
        }
    }

    fn status_text(&self) -> String {
        if let Some(notice) = self.notice.as_ref() {
            return notice.clone();
        }
        if self.loading {
            return String::from("正在加载动作...");
        }

        if self.actions.is_empty() {
            if self.query.trim().is_empty() {
                return String::from("还没有动作，当前先展示 seed data 动作仓库");
            }
            return String::from("没有匹配的动作");
        }

        if self.query.trim().is_empty() {
            format!("共 {} 个动作", self.actions.len())
        } else {
            format!("匹配到 {} 个动作", self.actions.len())
        }
    }
}

impl Render for QuickLaunchView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.ensure_inputs(window, cx);
        self.observe_query_input(cx);
        self.sync_runtime_state();

        if let Some(target) = self.focus_target.take() {
            match target {
                FocusTarget::Query => {
                    if let Some(query_input) = self.query_input.as_ref() {
                        window.focus(&query_input.focus_handle(cx));
                    }
                }
                FocusTarget::Pending(index) => {
                    if let Some(pending) = self.pending.as_ref()
                        && let Some(field) = pending.fields.get(index)
                        && let Some(input) = field.input.as_ref()
                    {
                        window.focus(&input.focus_handle(cx));
                    }
                }
                FocusTarget::EditorName => {
                    if let Some(editor) = self.editor.as_ref() {
                        window.focus(&editor.name_input.focus_handle(cx));
                    }
                }
            }
        }

        let handle = cx.entity();
        let actions = self.actions.clone();
        let running_action_ids = self.running_action_ids.clone();
        let selected = self.selected.min(actions.len().saturating_sub(1));
        let selected_running = actions
            .get(selected)
            .map(|action| running_action_ids.contains(&action.id))
            .unwrap_or(false);
        let query_input = self.query_input.clone().expect("query input missing");
        let message = self.status_text();
        let has_query = !self.query.trim().is_empty();
        let pending = self.pending.clone();
        let history = self.history.clone();
        let result = self.result.clone();
        let action_menu = self.action_menu.clone();
        let delete_confirm = self.delete_confirm.clone();
        let editor = self.editor.clone();
        let selected_action = actions.get(selected).cloned();

        div()
            .size_full()
            .bg(Theme::global(cx).background)
            .text_color(ui::text_primary(cx))
            .font_family(ui::font_ui())
            .p_2p5()
            .flex()
            .flex_col()
            .gap_1p5()
            .on_key_down(cx.listener(|view, event: &KeyDownEvent, _window, cx| {
                match event.keystroke.key.as_str() {
                    "escape" => {
                        if view.pending.is_some() {
                            view.close_pending(cx);
                        } else if view.editor.is_some() {
                            view.close_editor(cx);
                        } else if view.delete_confirm.is_some() {
                            view.close_delete_confirm(cx);
                        } else if view.action_menu.is_some() {
                            view.close_action_menu(cx);
                        } else if view.result.is_some() {
                            view.close_result(cx);
                        } else if view.history.is_some() {
                            view.close_history(cx);
                        }
                    }
                    "enter" if view.pending.is_some() => view.submit_pending(cx),
                    "up" if view.pending.is_none()
                        && view.editor.is_none()
                        && view.history.is_none()
                        && view.result.is_none() =>
                    {
                        view.move_selection(-1, cx)
                    }
                    "down"
                        if view.pending.is_none()
                            && view.editor.is_none()
                            && view.history.is_none()
                            && view.result.is_none() =>
                    {
                        view.move_selection(1, cx)
                    }
                    "enter" if view.editor.is_some() => view.save_editor(cx),
                    "enter"
                        if view.editor.is_none()
                            && view.history.is_none()
                            && view.result.is_none() =>
                    {
                        view.run_selected(cx)
                    }
                    _ => {}
                }
            }))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        div()
                            .text_size(px(14.0))
                            .font_weight(gpui::FontWeight::BOLD)
                            .child("快速启动"),
                    )
                    .child(
                        div()
                            .text_size(px(10.0))
                            .text_color(ui::text_secondary(cx))
                            .child(message),
                    ),
            )
            .child(search_row(
                handle.clone(),
                query_input,
                selected_running,
                cx,
            ))
            .child(
                selected_action
                    .map(|action| management_row(handle.clone(), action, cx).into_any_element())
                    .unwrap_or_else(|| div().into_any_element()),
            )
            .child({
                let list_container = div()
                    .id("quick-launch-list")
                    .flex_1()
                    .rounded(px(8.0))
                    .border_1()
                    .border_color(ui::border_light(cx))
                    .bg(ui::bg_surface(cx));
                if actions.is_empty() {
                    list_container
                        .overflow_y_scroll()
                        .child(empty_state(has_query, cx))
                        .into_any_element()
                } else {
                    let scroll = self.list_scroll.clone();
                    let handle = handle.clone();
                    let running_ids = running_action_ids.clone();
                    let latest_summaries = self.latest_run_summaries.clone();
                    let total = actions.len();
                    let actions_for_list = actions.clone();
                    list_container
                        .child(
                            uniform_list("quick-launch-rows", total, move |range, _window, cx| {
                                let theme = RowTheme::from_app(cx);
                                range
                                    .map(|index| {
                                        let action = actions_for_list[index].clone();
                                        let running = running_ids.contains(&action.id);
                                        action_row(
                                            handle.clone(),
                                            action,
                                            index,
                                            index == selected,
                                            running,
                                            latest_summaries.clone(),
                                            theme,
                                        )
                                    })
                                    .collect()
                            })
                            .track_scroll(scroll)
                            .size_full(),
                        )
                        .into_any_element()
                }
            })
            .child(if let Some(action_menu) = action_menu {
                let running = running_action_ids.contains(&action_menu.action.id);
                menu_overlay_shell(handle.clone(), action_menu, running, cx).into_any_element()
            } else if let Some(delete_confirm) = delete_confirm {
                overlay_shell(
                    cx,
                    "quick-launch-delete-overlay",
                    {
                        let handle = handle.clone();
                        move |_, cx| {
                            let _ = cx.update_entity(&handle, |view, cx| {
                                view.close_delete_confirm(cx);
                            });
                        }
                    },
                    delete_confirm_sheet(handle.clone(), delete_confirm, cx),
                )
                .into_any_element()
            } else if let Some(pending) = pending {
                overlay_shell(
                    cx,
                    "quick-launch-pending-overlay",
                    {
                        let handle = handle.clone();
                        move |_, cx| {
                            let _ = cx.update_entity(&handle, |view, cx| view.close_pending(cx));
                        }
                    },
                    pending_sheet(handle.clone(), pending, cx),
                )
                .into_any_element()
            } else if let Some(editor) = editor {
                overlay_shell(
                    cx,
                    "quick-launch-editor-overlay",
                    {
                        let handle = handle.clone();
                        move |_, cx| {
                            let _ = cx.update_entity(&handle, |view, cx| view.close_editor(cx));
                        }
                    },
                    action_editor_sheet(handle.clone(), editor, cx),
                )
                .into_any_element()
            } else if let Some(result) = result {
                overlay_shell(
                    cx,
                    "quick-launch-result-overlay",
                    {
                        let handle = handle.clone();
                        move |_, cx| {
                            let _ = cx.update_entity(&handle, |view, cx| view.close_result(cx));
                        }
                    },
                    result_sheet(handle.clone(), result, cx),
                )
                .into_any_element()
            } else if let Some(history) = history {
                overlay_shell(
                    cx,
                    "quick-launch-history-overlay",
                    {
                        let handle = handle.clone();
                        move |_, cx| {
                            let _ = cx.update_entity(&handle, |view, cx| view.close_history(cx));
                        }
                    },
                    history_sheet(handle, history, cx),
                )
                .into_any_element()
            } else {
                div().into_any_element()
            })
    }
}

mod chips;
mod editor;
mod format;
mod menu;
mod rows;
mod sheets;

use self::chips::*;
use self::editor::*;
use self::format::*;
use self::menu::*;
use self::rows::*;
use self::sheets::*;
