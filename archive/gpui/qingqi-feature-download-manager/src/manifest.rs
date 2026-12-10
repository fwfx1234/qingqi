use qingqi_plugin::{
    icon::IconRef,
    plugin::Manifest,
    plugin_spec::{
        PluginAccent, PluginCategory, PluginStats, PluginStatus, PluginVisualSpec,
        PluginWindowMode, WindowSpec,
    },
};

pub const PLUGIN_ID: &str = "download-manager";

pub fn manifest() -> Manifest {
    Manifest {
        id: PLUGIN_ID.into(),
        name: "下载管理器".into(),
        description: "多任务文件下载，支持断点续传与速度监控".into(),
        keywords: ["下载", "download", "文件", "file", "http", "url"]
            .into_iter()
            .map(Into::into)
            .collect(),
        icon: IconRef::asset("icons/download.svg"),
        prefixes: vec!["down".into(), "download".into()],
        mode: PluginWindowMode::Window,
        window: WindowSpec::ratio(0.88, 0.84)
            .with_dock_icon()
            .with_min_size(1180.0, 720.0),
        category: PluginCategory::Tool,
        status: PluginStatus::Ready,
        background: false,
        dynamic_commands: false,
        has_settings: false,
        visual: Some(PluginVisualSpec {
            icon: IconRef::asset("icons/download.svg"),
            accent: PluginAccent::Green,
            category: PluginCategory::Tool,
            status: PluginStatus::Ready,
            mode: PluginWindowMode::Window,
            window: WindowSpec::ratio(0.88, 0.84)
                .with_dock_icon()
                .with_min_size(1180.0, 720.0),
        }),
        stats: Some(PluginStats {
            primary: "多任务下载".into(),
            secondary: "断点续传".into(),
            tertiary: "reqwest".into(),
        }),
        command_hint: Some("输入 URL 或粘贴链接开始下载".into()),
        command_prefixes: ["down", "download"].into_iter().map(Into::into).collect(),
    }
}
