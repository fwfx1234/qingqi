use std::sync::Arc;

use gpui::{AnyElement, App, AppContext, Entity, IntoElement, Window};

use crate::{manifest, service::ApiService, view};
use qingqi_plugin::{
    command::{Command, ContextKind, ContextMatcher},
    database::DatabaseService,
    plugin::{Plugin, PluginCx, PluginId, PluginView, WindowView},
    storage::AppPaths,
};

pub struct ApiDebuggerPlugin {
    database: Arc<DatabaseService>,
    paths: AppPaths,
    service: Option<Arc<ApiService>>,
}

impl ApiDebuggerPlugin {
    pub fn new(database: Arc<DatabaseService>, paths: AppPaths) -> Self {
        Self {
            database,
            paths,
            service: None,
        }
    }

    fn service(&mut self) -> anyhow::Result<Arc<ApiService>> {
        if let Some(service) = &self.service {
            return Ok(Arc::clone(service));
        }
        let service = Arc::new(ApiService::new(
            Arc::clone(&self.database),
            self.paths.clone(),
        )?);
        self.service = Some(Arc::clone(&service));
        Ok(service)
    }
}

impl Plugin for ApiDebuggerPlugin {
    fn manifest(&self) -> qingqi_plugin::plugin::Manifest {
        manifest::manifest()
    }
    fn commands(&self, _query: &str) -> Vec<Command> {
        let manifest = self.manifest();
        vec![
            Command::plugin_open(
                manifest.id.as_ref(),
                manifest.name.as_ref(),
                manifest.description.as_ref(),
                manifest.keywords.iter().map(|s| s.as_ref()),
                manifest.command_prefixes.iter().map(|s| s.as_ref()),
                manifest.icon.as_str(),
            )
            .with_recommend_matchers([
                ContextMatcher::new(ContextKind::Url, 120),
                ContextMatcher::new(ContextKind::Url, 70),
            ]),
        ]
    }

    fn open(&mut self, _cx: &mut PluginCx<'_>) -> anyhow::Result<PluginView> {
        let service = self.service()?;
        Ok(PluginView::Window(Box::new(ApiDebuggerWindow {
            service,
            view: None,
        })))
    }

    fn close_idle(&mut self) {}
}

struct ApiDebuggerWindow {
    service: Arc<ApiService>,
    view: Option<Entity<view::ApiDebuggerView>>,
}

impl WindowView for ApiDebuggerWindow {
    fn plugin_id(&self) -> PluginId {
        manifest::PLUGIN_ID.into()
    }

    fn title(&self) -> Arc<str> {
        "API 调试器".into()
    }

    fn shell_icon(&self) -> Option<&'static str> {
        Some("icons/api.svg")
    }

    fn render(&mut self, window: &mut Window, cx: &mut App) -> AnyElement {
        let view = self
            .view
            .get_or_insert_with(|| {
                let service = Arc::clone(&self.service);
                cx.new(|cx| {
                    let mut view = view::ApiDebuggerView::new(service, window, cx);
                    view.observe_collection_filter(cx);
                    view.observe_service_updates(cx);
                    view.start_initial_load();
                    view
                })
            })
            .clone();
        view.into_any_element()
    }

    /// 弹层由视图声明、由窗口宿主统一绘制。
    fn layers(&mut self, window: &mut Window, cx: &mut App) -> qingqi_plugin::layer::LayerScope {
        let Some(view) = self.view.clone() else {
            return qingqi_plugin::layer::LayerScope::new();
        };
        view.update(cx, |view, cx| view.build_layers(window, cx))
    }

    fn on_escape(&mut self, _window: &mut Window, cx: &mut App) -> bool {
        let Some(view) = self.view.clone() else {
            return false;
        };
        view.update(cx, |view, cx| view.close_top_layer(cx))
    }

    fn has_open_layer(&self, cx: &App) -> bool {
        self.view
            .as_ref()
            .map(|view| view.read(cx).has_open_layer())
            .unwrap_or(false)
    }

    fn close_all_layers(&mut self, _window: &mut Window, cx: &mut App) {
        let Some(view) = self.view.clone() else {
            return;
        };
        view.update(cx, |view, cx| view.close_all_layers(cx));
    }
}
