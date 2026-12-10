use qingqi_plugin::{
    icon::IconRef,
    plugin::Manifest,
    plugin_spec::{
        PluginAccent, PluginCategory, PluginStats, PluginStatus, PluginVisualSpec,
        PluginWindowMode, WindowSpec,
    },
};

pub const PLUGIN_ID: &str = "api-debugger";

pub fn manifest() -> Manifest {
    Manifest {
        id: PLUGIN_ID.into(),
        name: "API 调试器".into(),
        description: "HTTP 接口测试，支持环境切换、参数编辑与响应查看".into(),
        keywords: ["api", "http", "接口", "测试", "request", "response", "env"]
            .into_iter()
            .map(Into::into)
            .collect(),
        icon: IconRef::asset("icons/api.svg"),
        prefixes: vec!["api".into(), "http".into()],
        mode: PluginWindowMode::Window,
        // 设计稿 §4：玻璃只用于启动器与内联工具，插件窗口一律实底。
        window: WindowSpec::ratio(0.88, 0.86)
            .with_dock_icon()
            .with_min_size(1200.0, 760.0),
        category: PluginCategory::Tool,
        status: PluginStatus::Ready,
        background: false,
        dynamic_commands: false,
        has_settings: false,
        visual: Some(PluginVisualSpec {
            icon: IconRef::asset("icons/api.svg"),
            accent: PluginAccent::Blue,
            category: PluginCategory::Tool,
            status: PluginStatus::Ready,
            mode: PluginWindowMode::Window,
            // 设计稿 §4：玻璃只用于启动器与内联工具，插件窗口一律实底。
            window: WindowSpec::ratio(0.88, 0.86)
                .with_dock_icon()
                .with_min_size(1200.0, 760.0),
        }),
        stats: Some(PluginStats {
            primary: "HTTP".into(),
            secondary: "环境变量".into(),
            tertiary: "请求编排".into(),
        }),
        command_hint: Some("集合树、环境切换、请求编辑与响应调试".into()),
        command_prefixes: ["api", "http"].into_iter().map(Into::into).collect(),
    }
}
