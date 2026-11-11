use gpui::{Hsla, Pixels, Rgba, hsla, px};

use qingqi_plugin::plugin_spec::PluginAccent;

// ── Spacing ──────────────────────────────────────────────────────────────

pub fn space_0p5() -> Pixels {
    px(2.0)
}
pub fn space_1() -> Pixels {
    px(4.0)
}
pub fn space_1p5() -> Pixels {
    px(6.0)
}
pub fn space_2() -> Pixels {
    px(8.0)
}
pub fn space_2p5() -> Pixels {
    px(10.0)
}
pub fn space_3() -> Pixels {
    px(12.0)
}
pub fn space_4() -> Pixels {
    px(16.0)
}
pub fn space_5() -> Pixels {
    px(20.0)
}
pub fn space_6() -> Pixels {
    px(24.0)
}

// ── Border Radii ─────────────────────────────────────────────────────────
// 设计稿 §3：控件 6 / 卡片 10 / 面板 14 / 窗口 16

pub fn radius_xs() -> Pixels {
    px(4.0)
}
pub fn radius_sm() -> Pixels {
    px(crate::token::RADIUS_CONTROL)
}
pub fn radius_md() -> Pixels {
    px(crate::token::RADIUS_CONTROL)
}
pub fn radius_lg() -> Pixels {
    px(crate::token::RADIUS_CARD)
}
pub fn radius_xl() -> Pixels {
    px(crate::token::RADIUS_PANEL)
}
pub fn radius_xxl() -> Pixels {
    px(crate::token::RADIUS_WINDOW)
}
pub fn radius_sheet() -> Pixels {
    px(crate::token::RADIUS_WINDOW)
}

// ── Font Sizes ───────────────────────────────────────────────────────────

pub fn font_size_title() -> Pixels {
    px(20.0)
}
pub fn font_size_heading() -> Pixels {
    px(15.0)
}
pub fn font_size_body() -> Pixels {
    px(13.0)
}
pub fn font_size_mono() -> Pixels {
    px(12.0)
}
pub fn font_size_nav() -> Pixels {
    px(13.0)
}
pub fn font_size_caption() -> Pixels {
    px(11.0)
}

// ── HTTP Method Colors ───────────────────────────────────────────────────
//
// 设计稿 §2：状态靠「文字色 + 小圆点 + 底纹」表达，不靠大色块。
// 方法色只借用语义色（成功 / 警告 / 危险），不再自造一套彩虹色。

pub fn http_method_color(method: &str, dark: bool) -> Rgba {
    let t = crate::token::Token::from_theme_name("default", dark);
    match method {
        "GET" => t.success.into(),
        "POST" => t.warning.into(),
        "PUT" => t.warning.into(),
        "DELETE" => t.danger.into(),
        "PATCH" => t.accent.into(),
        _ => t.muted_foreground.into(),
    }
}

// ── Accent color mapping ─────────────────────────────────────────────────
//
// 全项目只有一个强调色。`PluginAccent` 保留是为了兼容历史 manifest 数据，
// 但不再提供插件专属色；需要区分状态时用语义色（success / warning / danger）。

pub fn accent_color(_accent: PluginAccent) -> Rgba {
    crate::token::Token::light().accent.into()
}

pub fn accent_soft(_accent: PluginAccent) -> Rgba {
    crate::token::Token::light().accent_tint.into()
}

pub fn accent_soft_dark(_accent: PluginAccent) -> Rgba {
    crate::token::Token::dark().accent_tint.into()
}

// ── Helpers for rgba → hsla (for GPUI alpha compositing) ──────────────

pub fn rgba_with_alpha(color: Rgba, alpha: f32) -> Hsla {
    let r = color.r;
    let g = color.g;
    let b = color.b;
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if max == min {
        return hsla(0.0, 0.0, l, alpha);
    }
    let d = max - min;
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    let h = if max == r {
        (g - b) / d + (if g < b { 6.0 } else { 0.0 })
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    hsla(h / 6.0, s, l, alpha)
}
