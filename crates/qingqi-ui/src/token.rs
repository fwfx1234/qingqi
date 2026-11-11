//! 设计变量（Design Tokens）
//!
//! 唯一真相源：`docs/design/tokens/tokens.css` / `tokens.json`（设计稿 `Qingqi 界面视觉重构`）。
//!
//! 规则（见 `docs/design/README.md` §2）：
//! - 全项目**只有一个**强调色：青瓷 `#3E7C74`（暗色 `#8BBDB4`）。
//! - 不要在业务代码里写死颜色；需要新语义色时，同时补 Light / Dark 两档。
//! - 状态用「文字色 + 小圆点 + 底纹」表达，不用大色块。

use gpui::{App, Global, Hsla};

/// 由 `0xRRGGBB` 构造不透明颜色。
#[inline]
fn hex(value: u32) -> Hsla {
    // sRGB → HSL 转换（与 gpui 的 From<Rgba> 结果一致）。
    let r = ((value >> 16) & 0xFF) as f32 / 255.0;
    let g = ((value >> 8) & 0xFF) as f32 / 255.0;
    let b = (value & 0xFF) as f32 / 255.0;
    let max = if r > g { r } else { g };
    let max = if max > b { max } else { b };
    let min = if r < g { r } else { g };
    let min = if min < b { min } else { b };
    let l = (max + min) / 2.0;
    let mut h = 0.0;
    let mut s = 0.0;
    if max > min {
        let d = max - min;
        s = if l > 0.5 {
            d / (2.0 - max - min)
        } else {
            d / (max + min)
        };
        h = if (max - r).abs() < f32::EPSILON {
            (g - b) / d + if g < b { 6.0 } else { 0.0 }
        } else if (max - g).abs() < f32::EPSILON {
            (b - r) / d + 2.0
        } else {
            (r - g) / d + 4.0
        };
        h /= 6.0;
    }
    Hsla { h, s, l, a: 1.0 }
}

#[inline]
fn alpha(color: Hsla, a: f32) -> Hsla {
    Hsla { a, ..color }
}

#[derive(Clone)]
pub struct Token {
    // ── 表面 ────────────────────────────────────────────────────────────
    /// `surface_canvas` — 窗口底、内容区
    pub background: Hsla,
    /// `surface_card` — 卡片、输入框、弹层
    pub surface: Hsla,
    /// `surface_hover` — 行 / 按钮 hover
    pub surface_hover: Hsla,
    pub surface_active: Hsla,
    /// 次级填充（键帽、标签底）
    pub muted: Hsla,
    // ── 墨色 ────────────────────────────────────────────────────────────
    /// `ink_primary`
    pub foreground: Hsla,
    /// `ink_secondary`
    pub muted_foreground: Hsla,
    pub foreground_disabled: Hsla,
    /// `ink_tertiary`
    pub foreground_placeholder: Hsla,
    // ── 描边 ────────────────────────────────────────────────────────────
    /// `border_subtle`
    pub border: Hsla,
    /// `border_strong`
    pub border_strong: Hsla,
    pub border_focus: Hsla,
    // ── 强调 / 信号 ─────────────────────────────────────────────────────
    /// `accent_primary`
    pub accent: Hsla,
    /// `accent_tint` — 选中行底、标签底
    pub accent_tint: Hsla,
    pub success: Hsla,
    pub warning: Hsla,
    pub danger: Hsla,
    pub info: Hsla,
    // ── 控件 / 列表 ─────────────────────────────────────────────────────
    pub overlay: Hsla,
    pub list: Hsla,
    pub list_hover: Hsla,
    pub list_active: Hsla,
    pub list_active_border: Hsla,
    pub list_even: Hsla,
    pub list_head: Hsla,
    pub popover: Hsla,
    /// `surface_rail` — 左侧导航栏
    pub sidebar: Hsla,
    pub primary: Hsla,
    /// 历史别名，等同 `accent`（不允许第二个强调色）
    pub blue: Hsla,
    pub panel: Hsla,

    pub is_dark: bool,

    // Additional color/style accessors for plugin compat
    pub mode: crate::components::theme::ThemeMode,
    pub primary_active: Hsla,
    pub primary_hover: Hsla,
    pub secondary_active: Hsla,
    pub sidebar_accent: Hsla,
    pub sidebar_accent_foreground: Hsla,
    pub transparent: Hsla,
}

impl Token {
    pub fn is_dark(&self) -> bool {
        self.is_dark
    }
    pub fn from_theme_name(_name: &str, dark: bool) -> Self {
        if dark { Self::dark() } else { Self::light() }
    }

    pub fn dark() -> Self {
        Self::build(true)
    }
    pub fn light() -> Self {
        Self::build(false)
    }

    fn build(is_dark: bool) -> Self {
        if is_dark {
            // 暗色档：暖黑，不是纯黑
            let canvas = hex(0x141413);
            let card = hex(0x1C1C1A);
            let rail = hex(0x171716);
            let hover = hex(0x272623);
            let accent = hex(0x8BBDB4);
            let ink = hex(0xF2EFE9);
            Self {
                background: canvas,
                surface: card,
                surface_hover: hover,
                surface_active: hex(0x32312D),
                muted: rail,
                foreground: ink,
                muted_foreground: hex(0xA6A29A),
                foreground_disabled: hex(0x4E4B45),
                foreground_placeholder: hex(0x6F6B64),
                border: hex(0x2C2B27),
                border_strong: hex(0x403E38),
                border_focus: accent,
                accent,
                accent_tint: hex(0x283836),
                success: hex(0x7AA887),
                warning: hex(0xDAAD60),
                danger: hex(0xD47B6A),
                info: accent,
                overlay: alpha(hex(0x000000), 0.55),
                list: card,
                list_hover: hover,
                list_active: hex(0x283836),
                list_active_border: accent,
                list_even: card,
                list_head: rail,
                popover: card,
                sidebar: rail,
                primary: accent,
                blue: accent,
                panel: rail,
                mode: crate::components::theme::ThemeMode::Dark,
                primary_active: hex(0x9ECCC3),
                primary_hover: hex(0x7FB0A7),
                secondary_active: hex(0x32312D),
                sidebar_accent: accent,
                sidebar_accent_foreground: hex(0x141413),
                transparent: alpha(ink, 0.0),
                is_dark: true,
            }
        } else {
            // 浅色档：暖白纸感底 + 青瓷强调 + 1px 细描边
            let canvas = hex(0xF8F6F2);
            let card = hex(0xFFFFFF);
            let rail = hex(0xF3F0EA);
            let hover = hex(0xEFEBE4);
            let accent = hex(0x3E7C74);
            let ink = hex(0x1A1A1A);
            Self {
                background: canvas,
                surface: card,
                surface_hover: hover,
                surface_active: hex(0xE7E1D6),
                muted: rail,
                foreground: ink,
                muted_foreground: hex(0x5C5C5C),
                foreground_disabled: hex(0xB5B0A7),
                foreground_placeholder: hex(0x8E8A83),
                border: hex(0xE9E4DA),
                border_strong: hex(0xD9D2C6),
                border_focus: accent,
                accent,
                accent_tint: hex(0xE4EFEC),
                success: hex(0x5E8C6E),
                warning: hex(0xC99A4E),
                danger: hex(0xC0695A),
                info: accent,
                overlay: alpha(hex(0x1A1A1A), 0.32),
                list: card,
                list_hover: hover,
                list_active: hex(0xE4EFEC),
                list_active_border: accent,
                list_even: card,
                list_head: canvas,
                popover: card,
                sidebar: rail,
                primary: accent,
                blue: accent,
                panel: rail,
                mode: crate::components::theme::ThemeMode::Light,
                primary_active: hex(0x336861),
                primary_hover: hex(0x356E67),
                secondary_active: hex(0xE7E1D6),
                sidebar_accent: accent,
                sidebar_accent_foreground: hex(0xFFFFFF),
                transparent: alpha(ink, 0.0),
                is_dark: false,
            }
        }
    }

    fn default_token() -> Self {
        Self::light()
    }

    // ── 设计变量别名（与 tokens.css 同名，便于业务代码直读设计稿）──────────
    #[inline]
    pub fn canvas(&self) -> Hsla {
        self.background
    }
    #[inline]
    pub fn card(&self) -> Hsla {
        self.surface
    }
    #[inline]
    pub fn rail(&self) -> Hsla {
        self.sidebar
    }
    #[inline]
    pub fn ink_primary(&self) -> Hsla {
        self.foreground
    }
    #[inline]
    pub fn ink_secondary(&self) -> Hsla {
        self.muted_foreground
    }
    #[inline]
    pub fn ink_tertiary(&self) -> Hsla {
        self.foreground_placeholder
    }
    /// 选中行 / 标签底：强调色与底色混合的浅层。
    #[inline]
    pub fn accent_tint(&self) -> Hsla {
        self.accent_tint
    }

    // ── Field-access method compat (internal qingqi-ui code uses .field()) ──
    pub fn background(&self) -> Hsla {
        self.background
    }
    pub fn surface(&self) -> Hsla {
        self.surface
    }
    pub fn surface_hover(&self) -> Hsla {
        self.surface_hover
    }
    pub fn surface_active(&self) -> Hsla {
        self.surface_active
    }
    pub fn muted(&self) -> Hsla {
        self.muted
    }
    pub fn foreground(&self) -> Hsla {
        self.foreground
    }
    pub fn foreground_disabled(&self) -> Hsla {
        self.foreground_disabled
    }
    pub fn foreground_placeholder(&self) -> Hsla {
        self.foreground_placeholder
    }
    pub fn border(&self) -> Hsla {
        self.border
    }
    pub fn border_strong(&self) -> Hsla {
        self.border_strong
    }
    pub fn border_focus(&self) -> Hsla {
        self.border_focus
    }
    pub fn accent(&self) -> Hsla {
        self.accent
    }
    pub fn success(&self) -> Hsla {
        self.success
    }
    pub fn warning(&self) -> Hsla {
        self.warning
    }
    pub fn danger(&self) -> Hsla {
        self.danger
    }
    pub fn info(&self) -> Hsla {
        self.info
    }
    pub fn overlay(&self) -> Hsla {
        self.overlay
    }
    pub fn list(&self) -> Hsla {
        self.list
    }
    pub fn list_hover(&self) -> Hsla {
        self.list_hover
    }
    pub fn list_active(&self) -> Hsla {
        self.list_active
    }
    pub fn list_active_border(&self) -> Hsla {
        self.list_active_border
    }
    pub fn list_even(&self) -> Hsla {
        self.list_even
    }
    pub fn list_head(&self) -> Hsla {
        self.list_head
    }
    pub fn popover(&self) -> Hsla {
        self.popover
    }
    pub fn sidebar(&self) -> Hsla {
        self.sidebar
    }
    pub fn primary(&self) -> Hsla {
        self.primary
    }
    pub fn blue(&self) -> Hsla {
        self.blue
    }
    pub fn panel(&self) -> Hsla {
        self.panel
    }

    // ── Compound style methods ──────────────────────────────────────────
    pub fn danger_foreground(&self) -> Hsla {
        hex(0xFFFFFF)
    }
    pub fn danger_hover(&self) -> Hsla {
        lighten_hsla(self.danger, 0.06)
    }
    pub fn danger_active(&self) -> Hsla {
        darken_hsla(self.danger, 0.06)
    }

    pub fn warning_foreground(&self) -> Hsla {
        hex(0xFFFFFF)
    }
    pub fn warning_hover(&self) -> Hsla {
        lighten_hsla(self.warning, 0.06)
    }
    pub fn warning_active(&self) -> Hsla {
        darken_hsla(self.warning, 0.06)
    }

    pub fn success_foreground(&self) -> Hsla {
        hex(0xFFFFFF)
    }
    pub fn success_hover(&self) -> Hsla {
        lighten_hsla(self.success, 0.06)
    }
    pub fn success_active(&self) -> Hsla {
        darken_hsla(self.success, 0.06)
    }

    pub fn info_foreground(&self) -> Hsla {
        hex(0xFFFFFF)
    }
    pub fn info_hover(&self) -> Hsla {
        lighten_hsla(self.info, 0.06)
    }
    pub fn info_active(&self) -> Hsla {
        darken_hsla(self.info, 0.06)
    }

    pub fn primary_foreground(&self) -> Hsla {
        if self.is_dark {
            hex(0x141413)
        } else {
            hex(0xFFFFFF)
        }
    }
    pub fn primary_hover(&self) -> Hsla {
        if self.is_dark {
            lighten_hsla(self.primary, 0.06)
        } else {
            darken_hsla(self.primary, 0.04)
        }
    }
    pub fn primary_active(&self) -> Hsla {
        if self.is_dark {
            lighten_hsla(self.primary, 0.12)
        } else {
            darken_hsla(self.primary, 0.08)
        }
    }

    pub fn secondary_foreground(&self) -> Hsla {
        self.muted_foreground
    }
    pub fn secondary(&self) -> Hsla {
        self.surface
    }
    pub fn secondary_hover(&self) -> Hsla {
        self.surface_hover
    }
    pub fn secondary_active(&self) -> Hsla {
        self.surface_active
    }

    pub fn link_hover(&self) -> Hsla {
        darken_hsla(self.accent, 0.06)
    }
    pub fn link_active(&self) -> Hsla {
        darken_hsla(self.accent, 0.12)
    }
    pub fn link(&self) -> Hsla {
        self.accent
    }

    pub fn scrollbar_thumb(&self) -> Hsla {
        self.muted_foreground.opacity(0.35)
    }
    pub fn scrollbar_thumb_hover(&self) -> Hsla {
        self.muted_foreground.opacity(0.55)
    }
    pub fn scrollbar(&self) -> Hsla {
        self.transparent
    }
    pub fn scrollbar_show(&self) -> crate::components::scroll::ScrollbarShow {
        crate::components::scroll::ScrollbarShow::Scrolling
    }
    pub fn transparent(&self) -> Hsla {
        self.transparent
    }
    pub fn radius(&self) -> gpui::Pixels {
        gpui::px(RADIUS_CONTROL)
    }

    pub fn mode(&self) -> crate::components::theme::ThemeMode {
        if self.is_dark {
            crate::components::theme::ThemeMode::Dark
        } else {
            crate::components::theme::ThemeMode::Light
        }
    }

    /// No-op (used to sync system appearance; we build it from saved state).
    pub fn sync_system_appearance(_window: Option<&mut gpui::Window>, _cx: &mut App) {}

    // Additional color aliases for vendor compat
    pub fn switch(&self) -> Hsla {
        self.border_strong
    }
    pub fn switch_thumb(&self) -> Hsla {
        hex(0xFFFFFF)
    }
    pub fn sidebar_foreground(&self) -> Hsla {
        self.foreground
    }
    pub fn sidebar_accent(&self) -> Hsla {
        self.primary
    }
    pub fn sidebar_accent_foreground(&self) -> Hsla {
        self.sidebar_accent_foreground
    }
    pub fn sidebar_border(&self) -> Hsla {
        self.border
    }
}

// ── 度量（docs/design/README.md §3）─────────────────────────────────────
/// 圆角：控件 / 卡片 / 面板 / 窗口
pub const RADIUS_CONTROL: f32 = 6.0;
pub const RADIUS_CARD: f32 = 10.0;
pub const RADIUS_PANEL: f32 = 14.0;
pub const RADIUS_WINDOW: f32 = 16.0;

/// 控件高：小按钮 / 默认按钮 / 输入框 / 主操作
pub const CONTROL_SM: f32 = 28.0;
pub const CONTROL_MD: f32 = 32.0;
pub const CONTROL_INPUT: f32 = 36.0;
pub const CONTROL_PRIMARY: f32 = 44.0;

/// 界面骨架
pub const TITLE_BAR_HEIGHT: f32 = 44.0;
pub const STATUS_BAR_HEIGHT: f32 = 26.0;
pub const NAV_WIDTH: f32 = 216.0;
pub const NAV_WIDTH_WIDE: f32 = 232.0;

/// 行高
pub const ROW_COMPACT: f32 = 44.0;
pub const ROW_WITH_SUBTITLE: f32 = 58.0;

/// 间距（4 的倍数）
pub const GAP_XS: f32 = 4.0;
pub const GAP_SM: f32 = 8.0;
pub const GAP_MD: f32 = 12.0;
pub const GAP_LG: f32 = 16.0;
pub const GAP_XL: f32 = 20.0;
pub const GAP_2XL: f32 = 24.0;

/// 字号
pub const FONT_CAPTION: f32 = 11.0;
pub const FONT_SMALL: f32 = 12.0;
pub const FONT_BODY: f32 = 13.0;
pub const FONT_SUBTITLE: f32 = 15.0;
pub const FONT_TITLE: f32 = 20.0;

fn lighten_hsla(c: Hsla, amount: f32) -> Hsla {
    Hsla {
        l: (c.l + amount).clamp(0.0, 1.0),
        ..c
    }
}

fn darken_hsla(c: Hsla, amount: f32) -> Hsla {
    Hsla {
        l: (c.l - amount).clamp(0.0, 1.0),
        ..c
    }
}

#[derive(Clone)]
pub struct TokenState {
    pub token: Token,
}

impl Global for TokenState {}

pub fn tokens(cx: &App) -> Token {
    cx.try_global::<TokenState>()
        .map(|s| s.token.clone())
        .unwrap_or_else(Token::default_token)
}

pub fn install_tokens(cx: &mut App, dark: bool) {
    let token = Token::from_theme_name("default", dark);
    cx.set_global(TokenState { token });
}

pub fn tokens_mut(cx: &mut App) -> &mut Token {
    &mut cx.global_mut::<TokenState>().token
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn light_palette_matches_design_tokens() {
        let t = Token::light();
        assert_eq!(t.accent, hex(0x3E7C74));
        assert_eq!(t.background, hex(0xF8F6F2));
        assert_eq!(t.surface, hex(0xFFFFFF));
        assert_eq!(t.sidebar, hex(0xF3F0EA));
        assert_eq!(t.foreground, hex(0x1A1A1A));
        assert_eq!(t.muted_foreground, hex(0x5C5C5C));
        assert_eq!(t.foreground_placeholder, hex(0x8E8A83));
        assert_eq!(t.border, hex(0xE9E4DA));
        assert_eq!(t.border_strong, hex(0xD9D2C6));
        assert_eq!(t.accent_tint, hex(0xE4EFEC));
        assert_eq!(t.danger, hex(0xC0695A));
        assert_eq!(t.success, hex(0x5E8C6E));
        assert_eq!(t.warning, hex(0xC99A4E));
        // 只有一个强调色
        assert_eq!(t.blue, t.accent);
        assert_eq!(t.info, t.accent);
        assert_eq!(t.primary, t.accent);
    }

    #[test]
    fn dark_palette_matches_design_tokens() {
        let t = Token::dark();
        assert_eq!(t.accent, hex(0x8BBDB4));
        assert_eq!(t.background, hex(0x141413));
        assert_eq!(t.surface, hex(0x1C1C1A));
        assert_eq!(t.sidebar, hex(0x171716));
        assert_eq!(t.foreground, hex(0xF2EFE9));
        assert_eq!(t.accent_tint, hex(0x283836));
        assert_eq!(t.danger, hex(0xD47B6A));
        assert_eq!(t.success, hex(0x7AA887));
        assert_eq!(t.warning, hex(0xDAAD60));
    }

    #[test]
    fn hex_helper_roundtrips_known_colors() {
        let accent = hex(0x3E7C74);
        assert!((accent.h - 0.47).abs() < 0.01);
        assert!(accent.s > 0.3);
        assert_eq!(accent.a, 1.0);
    }
}
