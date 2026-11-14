use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PluginCategory {
    Tool,
    System,
    About,
}

impl PluginCategory {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Tool => "工具",
            Self::System => "系统",
            Self::About => "关于",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PluginStatus {
    Ready,
    Background,
    Preview,
}

impl PluginStatus {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Ready => "可用",
            Self::Background => "后台",
            Self::Preview => "预览",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PluginAccent {
    Blue,
    Cyan,
    Green,
    Purple,
    Amber,
    Rose,
    Slate,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum ViewMode {
    Inline,
    Window,
    List,
}

impl ViewMode {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Inline => "内嵌",
            Self::Window => "窗口",
            Self::List => "列表",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum WindowSize {
    Fixed {
        width: f32,
        height: f32,
    },
    Ratio {
        width: f32,
        height: f32,
    },
    /// Size to the available content area. For inline plugins this means
    /// the launcher panel flexes between a sensible min and max height;
    /// for window plugins this falls back to a default ratio.
    Auto,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum WindowBackgroundSpec {
    /// 标准不透明窗口 — 原生 OS 标题栏，无透明效果。
    #[default]
    Opaque,
    /// 毛玻璃模糊窗口。使用客户端装饰使标题栏透明，模糊效果边缘到边缘。
    /// macOS 保留原生交通灯按钮；其他平台叠加关闭按钮。
    Blurred,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowSpec {
    pub size: WindowSize,
    pub always_on_top: bool,
    #[serde(default)]
    pub background: WindowBackgroundSpec,
    #[serde(default)]
    pub show_in_dock: bool,
    /// 内容不被截断所需的最小窗口尺寸（逻辑像素，宽 × 高）。
    ///
    /// `Ratio` / `Auto` 在小屏上算出的尺寸会被抬到这个下限，
    /// 同时它作为 `window_min_size` 交给 OS，避免用户把窗口拖到侧栏挤压。
    /// 为 `None` 时沿用旧行为：窗口最小尺寸等于初始尺寸。
    #[serde(default)]
    pub min_size: Option<(f32, f32)>,
}

// ── Compatibility aliases for ongoing Manifest → Manifest migration ──

pub type PluginWindowMode = ViewMode;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginVisualSpec {
    pub icon: crate::icon::IconRef,
    pub accent: PluginAccent,
    pub category: PluginCategory,
    pub status: PluginStatus,
    pub mode: PluginWindowMode,
    pub window: WindowSpec,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginStats {
    pub primary: std::sync::Arc<str>,
    pub secondary: std::sync::Arc<str>,
    pub tertiary: std::sync::Arc<str>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PluginOverviewSection {
    pub title: std::sync::Arc<str>,
    pub body: std::sync::Arc<str>,
    pub items: Vec<std::sync::Arc<str>>,
}

impl PluginOverviewSection {
    pub fn new(
        title: impl Into<std::sync::Arc<str>>,
        body: impl Into<std::sync::Arc<str>>,
    ) -> Self {
        Self {
            title: title.into(),
            body: body.into(),
            items: Vec::new(),
        }
    }
}

impl WindowSpec {
    /// A fixed-size ordinary window (native OS titlebar + close button).
    pub const fn fixed(width: f32, height: f32) -> Self {
        Self {
            size: WindowSize::Fixed { width, height },
            always_on_top: false,
            background: WindowBackgroundSpec::Opaque,
            show_in_dock: false,
            min_size: None,
        }
    }

    /// A fixed-size floating panel that stays above other windows and draws
    /// its own close button (e.g. clipboard, anti-peeping).
    pub const fn fixed_topmost(width: f32, height: f32) -> Self {
        Self {
            size: WindowSize::Fixed { width, height },
            always_on_top: true,
            background: WindowBackgroundSpec::Opaque,
            show_in_dock: false,
            min_size: None,
        }
    }

    pub const fn ratio(width: f32, height: f32) -> Self {
        Self {
            size: WindowSize::Ratio { width, height },
            always_on_top: false,
            background: WindowBackgroundSpec::Opaque,
            show_in_dock: false,
            min_size: None,
        }
    }

    /// 毛玻璃窗口（比例尺寸）。模糊背景 + 客户端标题栏装饰。
    pub const fn ratio_blurred(width: f32, height: f32) -> Self {
        Self {
            size: WindowSize::Ratio { width, height },
            always_on_top: false,
            background: WindowBackgroundSpec::Blurred,
            show_in_dock: false,
            min_size: None,
        }
    }

    pub const fn auto() -> Self {
        Self {
            size: WindowSize::Auto,
            always_on_top: false,
            background: WindowBackgroundSpec::Opaque,
            show_in_dock: false,
            min_size: None,
        }
    }

    pub const fn from_size(size: WindowSize) -> Self {
        Self {
            size,
            always_on_top: false,
            background: WindowBackgroundSpec::Opaque,
            show_in_dock: false,
            min_size: None,
        }
    }

    pub const fn with_dock_icon(mut self) -> Self {
        self.show_in_dock = true;
        self
    }

    /// 声明内容不被截断所需的最小窗口尺寸。
    ///
    /// 用于内容有固定侧栏 / 多列表格的独立窗口插件：`Ratio` 在小屏上
    /// 算出的尺寸会被抬到该下限，OS 也会用它约束用户拖拽缩放。
    pub const fn with_min_size(mut self, width: f32, height: f32) -> Self {
        self.min_size = Some((width, height));
        self
    }
}

#[cfg(test)]
mod tests {
    use super::{WindowBackgroundSpec, WindowSize, WindowSpec};

    #[test]
    fn dock_icon_is_opt_in() {
        assert!(!WindowSpec::ratio(0.8, 0.8).show_in_dock);
        assert!(WindowSpec::ratio(0.8, 0.8).with_dock_icon().show_in_dock);
    }

    #[test]
    fn missing_dock_field_deserializes_as_false() {
        let spec: WindowSpec = serde_json::from_str(
            r#"{"size":{"Ratio":{"width":0.8,"height":0.7}},"always_on_top":false,"background":"Opaque"}"#,
        )
        .expect("legacy window spec should deserialize");

        assert_eq!(
            spec,
            WindowSpec {
                size: WindowSize::Ratio {
                    width: 0.8,
                    height: 0.7,
                },
                always_on_top: false,
                background: WindowBackgroundSpec::Opaque,
                show_in_dock: false,
                min_size: None,
            }
        );
    }

    #[test]
    fn min_size_is_opt_in_and_composes_with_dock_icon() {
        let spec = WindowSpec::ratio(0.86, 0.82)
            .with_min_size(1200.0, 760.0)
            .with_dock_icon();

        assert!(spec.show_in_dock);
        assert_eq!(spec.min_size, Some((1200.0, 760.0)));
    }

    #[test]
    fn legacy_window_spec_without_min_size_deserializes() {
        let spec: WindowSpec = serde_json::from_str(
            r#"{"size":{"Ratio":{"width":0.8,"height":0.7}},"always_on_top":false,"background":"Opaque"}"#,
        )
        .expect("legacy window spec should deserialize");

        assert_eq!(spec.min_size, None);
    }
}
