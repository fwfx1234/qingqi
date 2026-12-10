use std::cell::RefCell;
use std::collections::HashSet;
use std::sync::Arc;

use gpui::{
    AnyElement, AnyWindowHandle, App, AppContext, Context, Entity, InteractiveElement, IntoElement,
    ParentElement, Pixels, Render, StatefulInteractiveElement, Styled, Subscription, Task, Window,
    div, prelude::FluentBuilder, px,
};
use qingqi_ui::components::tree::TreeState;
use qingqi_ui::components::{
    Sizable, Size,
    button::{Button, ButtonVariants},
    input::InputState,
    theme::Theme,
};
use qingqi_ui::layer::{
    Layer, LayerScope, MeasuredTarget, Menu, MenuItem, MenuOption, Popover, modal_panel,
    option_list,
};

use crate::code_gen::CodeLanguage;
use crate::service::{
    ApiEnvironment, ApiGroup, ApiResponse, ApiService, AuthType, BodyMode, EditorTab, EnvDetailTab,
    HttpHistory, HttpMethod, ResponseTab,
};
use qingqi_ui::theme;
use qingqi_ui::ui;
use qingqi_ui::ui::glass;

use self::components::env_editor::open_env_editor_window;

use qingqi_plugin::plugin_spec::PluginAccent;

pub mod collection;
pub mod components;
pub mod editor;
pub mod env;
pub mod request;
pub mod response;
pub mod types;

pub(crate) const STACK_BREAKPOINT_PX: f32 = 980.0;
#[allow(unused)]
pub(crate) const ACCENT: PluginAccent = PluginAccent::Blue;

pub struct ApiDebuggerView {
    pub(crate) service: Arc<ApiService>,
    pub(crate) groups: Vec<ApiGroup>,
    pub(crate) environments: Vec<ApiEnvironment>,
    pub(crate) selected_request: usize,
    pub(crate) selected_scenario: Option<usize>,
    pub(crate) selected_environment: usize,
    pub(crate) editor_tab: EditorTab,
    pub(crate) response_tab: ResponseTab,
    pub(crate) response_code_lang: CodeLanguage,
    pub(crate) history_entries: Vec<HttpHistory>,
    pub(crate) env_detail_tab: EnvDetailTab,
    pub(crate) body_mode: BodyMode,
    pub(crate) auth_type: AuthType,
    pub(crate) show_method_popover: bool,
    pub(crate) show_env_popover: bool,
    /// 「导入 ▾」下拉是否展开
    pub(crate) show_import_menu: bool,
    /// 三个下拉触发器的窗口坐标（每帧测量，打开时读上一帧的值）
    pub(crate) method_anchor: MeasuredTarget,
    pub(crate) env_anchor: MeasuredTarget,
    pub(crate) import_anchor: MeasuredTarget,
    pub(crate) show_collection_menu: bool,
    pub(crate) collection_menu_title: String,
    pub(crate) collection_menu_position: Option<(f32, f32)>,
    pub(crate) collection_menu_node_id: String,
    pub(crate) collection_menu_kind: Option<components::collection_tree::MenuKind>,
    pub(crate) show_curl_import: bool,
    pub(crate) curl_import_input: Entity<InputState>,
    pub(crate) rename_node_id: String,
    pub(crate) renaming_node_id: String,
    pub(crate) rename_inline_input: Entity<InputState>,
    pub(crate) show_rename: bool,
    pub(crate) rename_input: Entity<InputState>,
    pub(crate) env_editor_window: Option<AnyWindowHandle>,
    pub(crate) path_input: Entity<InputState>,
    pub(crate) params_kv: types::KvEditor,
    pub(crate) path_kv: types::KvEditor,
    pub(crate) body_input: Entity<InputState>,
    pub(crate) headers_kv: types::KvEditor,
    pub(crate) cookies_kv: types::KvEditor,
    pub(crate) body_urlencoded_kv: types::KvEditor,
    pub(crate) body_form_data_kv: types::KvEditor,
    pub(crate) focus_inline_rename: bool,
    pub(crate) auth_bearer_input: Entity<InputState>,
    pub(crate) auth_basic_user_input: Entity<InputState>,
    pub(crate) auth_basic_pass_input: Entity<InputState>,
    pub(crate) auth_apikey_name_input: Entity<InputState>,
    pub(crate) auth_apikey_value_input: Entity<InputState>,
    pub(crate) auth_apikey_in_query: bool,
    pub(crate) pre_ops_input: Entity<InputState>,
    pub(crate) post_ops_input: Entity<InputState>,
    pub(crate) env_name_input: Entity<InputState>,
    pub(crate) env_base_url_input: Entity<InputState>,
    pub(crate) env_variables_input: Entity<InputState>,
    pub(crate) env_headers_input: Entity<InputState>,
    pub(crate) response: ApiResponse,
    pub(crate) notice: String,
    #[allow(dead_code)]
    pub(crate) last_revision: u64,
    pub(crate) tree_state: Entity<TreeState>,
    pub(crate) collapsed_nodes: RefCell<HashSet<String>>,
    /// 左侧「筛选接口」输入框（设计稿 05）。
    pub(crate) collection_filter: Entity<InputState>,
    pub(crate) last_collection_filter: String,
    /// 首次工作区数据是否已经回填到编辑区（异步加载）。
    pub(crate) initial_inputs_loaded: bool,
    /// 后台更新已到达、需要在下一帧把输入框刷成新请求内容。
    pub(crate) pending_input_reload: bool,
    /// 订阅 service 更新、驱动重绘的后台任务。
    update_task: Option<Task<()>>,
    subscriptions: Vec<Subscription>,
}

impl ApiDebuggerView {
    pub fn new(service: Arc<ApiService>, window: &mut Window, cx: &mut App) -> Self {
        // 首帧只搭骨架，**不在主线程读库**：数据库慢或被另一个实例占用时，
        // 同步读库会把主线程连窗口一起卡死（点了没反应、窗口永不出现）。
        // 真实数据由 `start_initial_load` 在工作线程读出，再经
        // `observe_service_updates` 回到界面。
        let groups = vec![ApiGroup {
            id: None,
            name: String::from("集合"),
            folders: Vec::new(),
            requests: vec![Self::placeholder_request()],
        }];
        let environments = vec![Self::placeholder_environment()];
        let notice = String::from("正在加载工作区…");
        let selected_request = 0usize;
        let selected_scenario = types::request_at(&groups, selected_request)
            .and_then(|request| (!request.scenarios.is_empty()).then_some(0));

        let base_request = types::request_at(&groups, selected_request)
            .cloned()
            .unwrap_or_else(Self::placeholder_request);
        let request = selected_scenario
            .and_then(|scenario_index| {
                base_request
                    .scenarios
                    .get(scenario_index)
                    .and_then(|scenario| scenario.request.as_deref())
            })
            .cloned()
            .unwrap_or_else(|| base_request.clone());
        let environment = environments
            .first()
            .cloned()
            .unwrap_or_else(|| ApiEnvironment {
                name: String::from("默认环境"),
                badge: String::from("默"),
                color: 0x3E7C74,
                base_url: String::from("http://127.0.0.1:8000"),
                variables: Vec::new(),
                headers: Vec::new(),
            });

        let (
            init_path,
            init_params,
            init_path_rows,
            init_body,
            init_headers,
            init_cookies,
            init_auth,
            init_pre_ops,
            init_post_ops,
            init_editor_tab,
        ) = (
            request.path.clone(),
            types::format_rows(&request.params),
            types::format_rows(&request.path_rows),
            request.body.clone(),
            types::format_rows(&request.headers),
            types::format_rows(&request.cookies),
            types::format_rows(&request.auth),
            request.pre_ops.clone(),
            request.post_ops.clone(),
            EditorTab::Params,
        );

        let rev = service.revision();
        let init_auth_form = types::derive_auth_form(&types::parse_rows(&init_auth));

        let tree_state = {
            let mut idx = 0usize;
            let items =
                components::collection_tree::build_tree_items(&groups, &mut idx, &HashSet::new());
            cx.new(|cx| TreeState::new(cx).items(items))
        };

        Self {
            service,
            groups,
            environments,
            selected_request,
            selected_scenario,
            selected_environment: 0,
            editor_tab: init_editor_tab,
            response_tab: ResponseTab::Body,
            response_code_lang: CodeLanguage::Curl,
            history_entries: Vec::new(),
            env_detail_tab: EnvDetailTab::Variables,
            body_mode: BodyMode::from_db(&types::detect_body_mode(&init_body)),
            auth_type: init_auth_form.auth_type.unwrap_or(AuthType::None),
            show_method_popover: false,
            show_env_popover: false,
            show_import_menu: false,
            method_anchor: MeasuredTarget::new(),
            env_anchor: MeasuredTarget::new(),
            import_anchor: MeasuredTarget::new(),
            show_collection_menu: false,
            collection_menu_title: String::from("集合"),
            collection_menu_position: None,
            collection_menu_node_id: String::new(),
            collection_menu_kind: None,
            show_curl_import: false,
            curl_import_input: types::multiline_input(window, cx, "", "粘贴 cURL 命令..."),
            show_rename: false,
            rename_input: types::single_input(window, cx, "", "输入新名称..."),
            rename_node_id: String::new(),
            renaming_node_id: String::new(),
            rename_inline_input: types::single_input(window, cx, "", "重命名..."),
            env_editor_window: None,
            path_input: types::single_input(window, cx, &init_path, "/api/v1/user/info"),
            params_kv: types::KvEditor::from_text(window, cx, &init_params),
            path_kv: types::KvEditor::from_text(window, cx, &init_path_rows),
            body_input: types::multiline_input(window, cx, &init_body, "{ }"),
            headers_kv: types::KvEditor::from_text(window, cx, &init_headers),
            cookies_kv: types::KvEditor::from_text(window, cx, &init_cookies),
            auth_bearer_input: types::single_input(window, cx, &init_auth_form.bearer, "Token"),
            auth_basic_user_input: types::single_input(
                window,
                cx,
                &init_auth_form.basic_user,
                "用户名",
            ),
            auth_basic_pass_input: types::single_input(
                window,
                cx,
                &init_auth_form.basic_pass,
                "密码",
            ),
            auth_apikey_name_input: types::single_input(
                window,
                cx,
                &init_auth_form.apikey_name,
                "Key（如 X-API-Key）",
            ),
            auth_apikey_value_input: types::single_input(
                window,
                cx,
                &init_auth_form.apikey_value,
                "Value",
            ),
            auth_apikey_in_query: init_auth_form.in_query,
            pre_ops_input: types::multiline_input(window, cx, &init_pre_ops, "Pre-ops"),
            post_ops_input: types::multiline_input(window, cx, &init_post_ops, "Post-ops"),
            env_name_input: types::single_input(window, cx, &environment.name, "环境名称"),
            env_base_url_input: types::single_input(
                window,
                cx,
                &environment.base_url,
                "http://localhost:8080",
            ),
            env_variables_input: types::multiline_input(
                window,
                cx,
                &types::format_rows(&environment.variables),
                "KEY=VALUE",
            ),
            env_headers_input: types::multiline_input(
                window,
                cx,
                &types::format_rows(&environment.headers),
                "KEY=VALUE",
            ),
            response: types::sample_response(),
            notice,
            last_revision: rev,
            tree_state,
            body_urlencoded_kv: types::KvEditor::new(window, cx, &[]),
            body_form_data_kv: types::KvEditor::new(window, cx, &[]),
            focus_inline_rename: false,
            collapsed_nodes: RefCell::new(HashSet::new()),
            collection_filter: types::single_input(window, cx, "", "筛选接口"),
            last_collection_filter: String::new(),
            initial_inputs_loaded: false,
            pending_input_reload: false,
            update_task: None,
            subscriptions: Vec::new(),
        }
    }

    /// 订阅左侧「筛选接口」输入，输入变化时重建集合树（保持请求原始下标）。
    pub fn observe_collection_filter(&mut self, cx: &mut Context<Self>) {
        let input = self.collection_filter.clone();
        self.subscriptions
            .push(cx.observe(&input, |view, _, cx| view.apply_collection_filter(cx)));
    }

    /// 触发首次工作区加载（在工作线程执行，不阻塞开窗）。
    pub fn start_initial_load(&self) {
        self.service.load_workspace_async();
    }

    /// 订阅 service 的更新信号，收到后请求一次重绘。
    ///
    /// 没有订阅时，后台加载/请求结果只有在别的事件触发重绘后才会被
    /// `sync_service_updates` 读到，界面看起来像「没反应」。
    pub fn observe_service_updates(&mut self, cx: &mut Context<Self>) {
        let receiver = Arc::new(std::sync::Mutex::new(self.service.subscribe_updates()));
        self.update_task = Some(cx.spawn(async move |this, cx| {
            loop {
                let receiver = Arc::clone(&receiver);
                let received = cx
                    .background_executor()
                    .spawn(async move {
                        receiver
                            .lock()
                            .ok()
                            .and_then(|receiver| receiver.recv().ok())
                    })
                    .await;
                if received.is_none() {
                    // service 被释放，订阅通道关闭。
                    break;
                }
                if this.update(cx, |_, cx| cx.notify()).is_err() {
                    break;
                }
            }
        }));
    }

    pub fn apply_collection_filter(&mut self, cx: &mut Context<Self>) {
        let filter = self.collection_filter.read(cx).value().to_string();
        if filter == self.last_collection_filter {
            return;
        }
        self.last_collection_filter = filter.clone();
        let mut idx = 0usize;
        let items = components::collection_tree::build_tree_items_filtered(
            &self.groups,
            &mut idx,
            &self.collapsed_nodes.borrow(),
            &filter,
        );
        let saved_ix = self.tree_state.read(cx).selected_index();
        self.tree_state.update(cx, |tree, cx| {
            tree.set_items(items, cx);
            tree.set_selected_index(saved_ix, cx);
        });
        cx.notify();
    }
}

// ===== 弹层声明（由窗口根的 layer_host 统一绘制）=====

impl ApiDebuggerView {
    pub(crate) fn toggle_method_menu(&mut self, cx: &mut Context<Self>) {
        self.show_method_popover = !self.show_method_popover;
        self.show_env_popover = false;
        self.show_import_menu = false;
        cx.notify();
    }

    pub(crate) fn toggle_env_menu(&mut self, cx: &mut Context<Self>) {
        self.show_env_popover = !self.show_env_popover;
        self.show_method_popover = false;
        self.show_import_menu = false;
        cx.notify();
    }

    pub(crate) fn toggle_import_menu(&mut self, cx: &mut Context<Self>) {
        self.show_import_menu = !self.show_import_menu;
        self.show_method_popover = false;
        self.show_env_popover = false;
        cx.notify();
    }

    /// 声明本帧要画的所有弹层。**push 顺序 = 从下到上**。
    pub fn build_layers(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> LayerScope {
        let mut scope = LayerScope::new();
        let handle = cx.entity();
        let app: &App = cx;

        // —— 模态：cURL 导入 / 重命名（同一时刻只开一个）——
        if self.show_curl_import {
            let input = self.curl_import_input.clone();
            let h = handle.clone();
            scope.push(modal_panel("api-curl-import", move |_window, cx| {
                components::dialogs::curl_import_dialog(h, input, cx).into_any_element()
            }));
        } else if self.show_rename {
            let input = self.rename_input.clone();
            let h = handle.clone();
            scope.push(modal_panel("api-rename", move |_window, cx| {
                components::dialogs::rename_dialog(h, input, cx).into_any_element()
            }));
        }

        // —— 锚定下拉：方法 / 环境 / 导入 ——
        if self.show_method_popover
            && let Some(bounds) = self.method_anchor.bounds()
        {
            let current = self.selected_request().method;
            let options = HttpMethod::all()
                .into_iter()
                .map(|method| {
                    let color =
                        theme::http_method_color(method.label(), Theme::global(app).is_dark());
                    let row = div().flex().items_center().child(
                        div()
                            .font_family(ui::font_mono())
                            .text_size(px(12.0))
                            .font_weight(gpui::FontWeight::BOLD)
                            .text_color(color)
                            .whitespace_nowrap()
                            .child(method.label()),
                    );
                    MenuOption::new(row).active(method == current).on_select({
                        let handle = handle.clone();
                        move |_, cx| {
                            handle.update(cx, |view, cx| {
                                view.set_method(method, cx);
                                view.show_method_popover = false;
                                cx.notify();
                            });
                        }
                    })
                })
                .collect();
            scope.push(anchored_popover(
                "api-method-menu",
                bounds,
                140.0,
                option_list(options, app),
                close_flag(handle.clone(), |view| &mut view.show_method_popover),
            ));
        }

        if self.show_env_popover
            && let Some(bounds) = self.env_anchor.bounds()
        {
            let current = self.selected_environment;
            let mut options = Vec::new();
            for (index, env) in self.environments.iter().enumerate() {
                let row = div()
                    .flex()
                    .flex_col()
                    .gap(px(2.0))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(8.0))
                            .child(components::shared::circle_badge(
                                &env.badge, env.color, 14.0,
                            ))
                            .child(
                                div()
                                    .text_size(px(12.0))
                                    .font_weight(gpui::FontWeight::SEMIBOLD)
                                    .text_color(ui::text_primary(app))
                                    .child(env.name.clone()),
                            ),
                    )
                    .child(
                        div()
                            .text_size(px(10.0))
                            .text_color(ui::text_secondary(app))
                            .child(env.base_url.clone()),
                    );
                options.push(MenuOption::new(row).active(index == current).on_select({
                    let handle = handle.clone();
                    move |_, cx| {
                        handle.update(cx, |view, cx| {
                            view.select_environment(index, cx);
                            view.show_env_popover = false;
                            cx.notify();
                        });
                    }
                }));
            }
            options.push(
                MenuOption::new(
                    div()
                        .px(px(4.0))
                        .text_size(px(11.0))
                        .text_color(ui::text_secondary(app))
                        .child("环境管理"),
                )
                .on_select({
                    let handle = handle.clone();
                    move |_, cx| {
                        handle.update(cx, |view, cx| {
                            view.show_env_popover = false;
                            cx.notify();
                        });
                        open_env_editor_window(handle.clone(), cx);
                    }
                }),
            );
            scope.push(anchored_popover(
                "api-env-menu",
                bounds,
                240.0,
                option_list(options, app),
                close_flag(handle.clone(), |view| &mut view.show_env_popover),
            ));
        }

        if self.show_import_menu
            && let Some(bounds) = self.import_anchor.bounds()
        {
            let menu = Menu::anchor_to("api-import-menu", bounds)
                .width(px(160.0))
                .item(MenuItem::new("cURL").on_click({
                    let handle = handle.clone();
                    move |_, _, cx| {
                        handle.update(cx, |view, cx| {
                            view.show_import_menu = false;
                            view.show_curl_import = true;
                            cx.notify();
                        });
                    }
                }))
                .item(MenuItem::new("OpenAPI").on_click({
                    let handle = handle.clone();
                    move |_, _, cx| {
                        handle.update(cx, |view, cx| {
                            view.show_import_menu = false;
                            view.import_openapi_file();
                            cx.notify();
                        });
                    }
                }))
                .item(MenuItem::new("Postman").on_click({
                    let handle = handle.clone();
                    move |_, _, cx| {
                        handle.update(cx, |view, cx| {
                            view.show_import_menu = false;
                            view.import_postman_file();
                            cx.notify();
                        });
                    }
                }))
                .on_dismiss(close_flag(handle.clone(), |view| {
                    &mut view.show_import_menu
                }));
            scope.push(menu.into());
        }

        // —— 右键菜单：压在最上面 ——
        if self.show_collection_menu
            && let Some((x, y)) = self.collection_menu_position
        {
            scope.push(
                components::context_menu::collection_menu(
                    handle.clone(),
                    gpui::point(px(x), px(y)),
                    self.collection_menu_title.clone(),
                    self.collection_menu_node_id.clone(),
                    self.collection_menu_kind
                        .unwrap_or(components::collection_tree::MenuKind::Folder),
                )
                .into(),
            );
        }

        scope
    }

    pub fn has_open_layer(&self) -> bool {
        self.show_curl_import
            || self.show_rename
            || self.show_method_popover
            || self.show_env_popover
            || self.show_import_menu
            || self.show_collection_menu
    }

    /// Esc 只回退一层；返回 `false` 表示没有层可关。
    pub fn close_top_layer(&mut self, cx: &mut Context<Self>) -> bool {
        if self.show_collection_menu {
            self.close_collection_menu();
            cx.notify();
            return true;
        }
        if self.show_import_menu {
            self.show_import_menu = false;
            cx.notify();
            return true;
        }
        if self.show_method_popover {
            self.show_method_popover = false;
            cx.notify();
            return true;
        }
        if self.show_env_popover {
            self.show_env_popover = false;
            cx.notify();
            return true;
        }
        if self.show_rename {
            self.show_rename = false;
            cx.notify();
            return true;
        }
        if self.show_curl_import {
            self.show_curl_import = false;
            cx.notify();
            return true;
        }
        false
    }

    pub fn close_all_layers(&mut self, cx: &mut Context<Self>) {
        self.show_collection_menu = false;
        self.show_import_menu = false;
        self.show_method_popover = false;
        self.show_env_popover = false;
        self.show_rename = false;
        self.show_curl_import = false;
        cx.notify();
    }
}

/// 关闭某个布尔字段的 `on_dismiss` 回调（下拉类层通用）。
fn close_flag(
    handle: Entity<ApiDebuggerView>,
    pick: impl Fn(&mut ApiDebuggerView) -> &mut bool + 'static,
) -> impl Fn(&mut Window, &mut App) + 'static {
    move |_, cx| {
        handle.update(cx, |view, cx| {
            *pick(view) = false;
            cx.notify();
        });
    }
}

/// 触发器正下方的非模态浮层。
fn anchored_popover(
    id: &'static str,
    bounds: gpui::Bounds<Pixels>,
    width: f32,
    content: AnyElement,
    on_dismiss: impl Fn(&mut Window, &mut App) + 'static,
) -> Layer {
    Popover::anchor_to(id, bounds)
        .width(px(width))
        .padding(px(4.0))
        .content(content)
        .on_dismiss(on_dismiss)
        .into()
}

impl Render for ApiDebuggerView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.sync_service_updates(cx);
        // 首次异步加载完成后，把编辑区刷成真实选中的请求。
        if self.pending_input_reload {
            self.pending_input_reload = false;
            self.initial_inputs_loaded = true;
            self.reload_request_inputs(window, cx);
        }

        let stacked = window.bounds().size.width < px(STACK_BREAKPOINT_PX);

        let entity = cx.entity();
        let editor_tab = self.editor_tab;
        let body_mode = self.body_mode;
        let auth_type = self.auth_type;
        let response_tab = self.response_tab;
        let path_input = self.path_input.clone();
        let editor_text_input = self.text_editor_input(editor_tab);
        let editor_kv_rows = self
            .kv_editor(editor_tab)
            .map(|editor| editor.rows.clone())
            .unwrap_or_default();
        let editor_auth_form = self.auth_form_inputs();
        let response = self.response.clone();
        let response_text = self.response_text();
        let response_history = self.history_entries.clone();
        let response_code_lang = self.response_code_lang;
        let notice = self.notice.clone();
        let current_request = self.selected_request().clone();
        let current_environment = self.selected_environment().clone();
        let in_flight = self.service.is_in_flight();
        let current_method = self.selected_request().method;
        let method_anchor = self.method_anchor.clone();
        let env_anchor = self.env_anchor.clone();
        let import_anchor = self.import_anchor.clone();

        let app: &App = cx;

        div()
            .relative()
            .size_full()
            .bg(glass::bg(cx))
            .rounded(px(12.0))
            .overflow_hidden()
            .font_family(".SystemUIFont")
            .text_color(Theme::global(cx).foreground)
            .child(
                div()
                    .size_full()
                    .pt(px(0.0))
                    .pl(px(8.0))
                    .pr(px(8.0))
                    .pb(px(6.0))
                    .flex()
                    .flex_col()
                    .child(
                        div()
                            .flex_1()
                            .min_h(px(0.0))
                            .flex()
                            .gap(px(10.0))
                            .when(stacked, |layout| layout.flex_col())
                            .when(!stacked, |layout| layout.flex_row())
                            .child(
                                div()
                                    .w(px(260.0))
                                    .min_h(px(0.0))
                                    .flex()
                                    .flex_col()
                                    .gap(px(6.0))
                                    .child(
                                        // ── 设计稿 05：筛选接口 + 动作链接行 ──────
                                        div()
                                            .px(px(10.0))
                                            .pt(px(8.0))
                                            .pb(px(6.0))
                                            .flex()
                                            .flex_col()
                                            .gap(px(6.0))
                                            .child(
                                                div()
                                                    .h(px(30.0))
                                                    .w_full()
                                                    .flex()
                                                    .items_center()
                                                    .gap(px(6.0))
                                                    .px(px(8.0))
                                                    .rounded(px(8.0))
                                                    .bg(Theme::global(cx).surface)
                                                    .border_1()
                                                    .border_color(glass::divider(cx))
                                                    .child(ui::icon_element(
                                                        "search.svg",
                                                        ui::text_tertiary(cx).into(),
                                                        13.0,
                                                    ))
                                                    .child(
                                                        div()
                                                            .flex_1()
                                                            .min_w(px(0.0))
                                                            .text_size(px(12.0))
                                                            .child(
                                                                qingqi_ui::components::input::Input::new(
                                                                    &self.collection_filter,
                                                                )
                                                                .appearance(false)
                                                                .text_size(px(12.0)),
                                                            ),
                                                    ),
                                            )
                                            .child(
                                                div()
                                                    .flex()
                                                    .items_center()
                                                    .gap(px(12.0))
                                                    .text_size(px(12.0))
                                                    .text_color(Theme::global(cx).accent)
                                                    .child({
                                                        let v = entity.clone();
                                                        sidebar_link("api-link-new-endpoint", "新建接口", cx)
                                                            .on_click(move |_, _, cx| {
                                                                v.update(cx, |view, _cx| {
                                                                    view.collection_menu_node_id = String::new();
                                                                    view.create_new_endpoint();
                                                                });
                                                            })
                                                    })
                                                    .child({
                                                        let v = entity.clone();
                                                        sidebar_link("api-link-new-folder", "新建文件夹", cx)
                                                            .on_click(move |_, _, cx| {
                                                                v.update(cx, |view, _cx| {
                                                                    view.collection_menu_node_id = String::new();
                                                                    view.create_new_folder();
                                                                });
                                                            })
                                                    })
                                                    .child({
                                                        let v = entity.clone();
                                                        let accent = Theme::global(cx).accent;
                                                        import_anchor.attach(
                                                            Button::new("api-link-import")
                                                                .label("导入 ▾")
                                                                .ghost()
                                                                .with_size(Size::XSmall)
                                                                .text_color(accent)
                                                                .on_click(move |_, _, cx| {
                                                                    v.update(cx, |view, cx| {
                                                                        view.toggle_import_menu(cx)
                                                                    });
                                                                }),
                                                        )
                                                    })
                                                    .child({
                                                        let v = entity.clone();
                                                        sidebar_link("api-link-export", "导出", cx)
                                                            .on_click(move |_, _, cx| {
                                                                v.update(cx, |view, _cx| view.export_openapi());
                                                            })
                                                    }),
                                            )
                                            .child(
                                                div()
                                                    .text_size(px(11.0))
                                                    .text_color(ui::text_tertiary(cx))
                                                    .child("导入 OpenAPI / Postman / cURL"),
                                            ),
                                    )
                                    .child(components::collection_tree::collection_tree(
                                        entity.clone(),
                                        self.tree_state.clone(),
                                        self.focus_inline_rename,
                                        app,
                                    )),
                            )
                            .child(
                                div()
                                    .flex_1()
                                    .min_w(px(0.0))
                                    .border_1()
                                    .border_color(glass::divider(cx))
                                    .bg(glass::bg(cx))
                                    .rounded(px(10.0))
                                    .overflow_hidden()
                                    .flex()
                                    .flex_col()
                                    .child(components::action_bar::action_bar(
                                        entity.clone(),
                                        current_request.clone(),
                                        current_environment.clone(),
                                        path_input,
                                        in_flight,
                                        app,
                                        current_method,
                                        method_anchor.clone(),
                                        env_anchor.clone(),
                                    ))
                                    .child(
                                        components::shared::content_split(stacked)
                                            .child(components::editor_panel::editor_panel(
                                                entity.clone(),
                                                editor_tab,
                                                editor_text_input,
                                                editor_kv_rows,
                                                self.body_urlencoded_kv.rows.clone(),
                                                self.body_form_data_kv.rows.clone(),
                                                editor_auth_form,
                                                body_mode,
                                                auth_type,
                                                current_request.clone(),
                                                app,
                                            ))
                                            .child(components::response_panel::response_panel(
                                                entity.clone(),
                                                response_tab,
                                                response,
                                                response_text,
                                                response_history,
                                                response_code_lang,
                                                notice,
                                                app,
                                            )),
                                    ),
                            ),
                    ),
            )
    }
}

/// 左栏动作链接（设计稿 05：青瓷文字，无底）。
fn sidebar_link(id: &'static str, label: &'static str, cx: &App) -> gpui::Stateful<gpui::Div> {
    let hover = glass::hover_bg(cx);
    div()
        .id(id)
        .text_size(px(12.0))
        .cursor_pointer()
        .hover(move |style| style.bg(hover).rounded(px(4.0)).cursor_pointer())
        .child(label)
}

#[cfg(test)]
mod tests {
    use super::types::*;
    use crate::service::*;

    #[test]
    fn parse_rows_decodes_disabled_prefix() {
        let rows = parse_rows("Accept=application/json\n# X-Debug=1\nempty");
        assert_eq!(rows.len(), 3);

        assert!(rows[0].enabled);
        assert_eq!(rows[0].key, "Accept");
        assert_eq!(rows[0].value, "application/json");

        assert!(!rows[1].enabled);
        assert_eq!(rows[1].key, "X-Debug");
        assert_eq!(rows[1].value, "1");

        assert!(rows[2].enabled);
        assert_eq!(rows[2].key, "empty");
        assert_eq!(rows[2].value, "");
    }

    #[test]
    fn format_rows_encodes_disabled_prefix() {
        let rows = vec![
            KeyValueRow::new("a", "1"),
            KeyValueRow {
                enabled: false,
                key: "b".into(),
                value: "2".into(),
                value_type: String::new(),
                description: String::new(),
            },
        ];
        assert_eq!(format_rows(&rows), "a=1\n# b=2");
    }

    #[test]
    fn rows_text_roundtrip_preserves_enabled() {
        let original = vec![
            KeyValueRow::new("page", "1"),
            KeyValueRow {
                enabled: false,
                key: "limit".into(),
                value: "10".into(),
                value_type: String::new(),
                description: String::new(),
            },
            KeyValueRow::new("sort", "desc"),
        ];
        let restored = parse_rows(&format_rows(&original));
        assert_eq!(restored.len(), original.len());
        for (a, b) in original.iter().zip(restored.iter()) {
            assert_eq!(a.enabled, b.enabled);
            assert_eq!(a.key, b.key);
            assert_eq!(a.value, b.value);
        }
    }

    #[test]
    fn rows_text_roundtrip_preserves_type_and_description() {
        let original = vec![KeyValueRow {
            enabled: true,
            key: "page".into(),
            value: "1".into(),
            value_type: "number".into(),
            description: "页码".into(),
        }];

        let text = format_rows(&original);
        assert_eq!(text, "page=1\tnumber\t页码");

        let restored = parse_rows(&text);
        assert_eq!(restored.len(), 1);
        assert_eq!(restored[0].value_type, "number");
        assert_eq!(restored[0].description, "页码");
    }

    #[test]
    fn value_with_hash_is_not_treated_as_disabled() {
        let rows = parse_rows("color=#fff");
        assert_eq!(rows.len(), 1);
        assert!(rows[0].enabled);
        assert_eq!(rows[0].key, "color");
        assert_eq!(rows[0].value, "#fff");
    }

    #[test]
    fn content_type_extension_maps_known_types() {
        assert_eq!(
            content_type_extension("application/json; charset=utf-8"),
            "json"
        );
        assert_eq!(content_type_extension("image/png"), "png");
        assert_eq!(content_type_extension("text/html"), "html");
        assert_eq!(content_type_extension("application/octet-stream"), "txt");
        assert_eq!(content_type_extension(""), "txt");
    }

    #[test]
    fn binary_content_types_are_flagged() {
        assert!(is_binary_content_type("image/jpeg"));
        assert!(is_binary_content_type("application/pdf"));
        assert!(is_binary_content_type("video/mp4"));
        assert!(!is_binary_content_type("application/json"));
        assert!(!is_binary_content_type("text/plain"));
    }
}
