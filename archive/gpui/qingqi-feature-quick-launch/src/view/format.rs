//! 纯展示格式化：文案、图标、状态标签。

use super::*;

pub(super) fn split_csv(text: &str) -> Vec<String> {
    text.split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

pub(super) fn parse_env_lines(text: &str) -> HashMap<String, String> {
    text.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let (key, value) = trimmed.split_once('=')?;
            let key = key.trim();
            if key.is_empty() {
                return None;
            }
            Some((key.to_string(), value.trim().to_string()))
        })
        .collect()
}

pub(super) fn format_env_lines(env: &HashMap<String, String>) -> String {
    let mut items = env
        .iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>();
    items.sort();
    items.join("\n")
}

pub(super) fn subtitle_for(action: &QuickAction) -> String {
    if !action.description.trim().is_empty() {
        return preview_text(&action.description);
    }
    if action.kind == ActionKind::Script && !action.interpreter.trim().is_empty() {
        return format!(
            "{} · {}",
            action.script_type.label(),
            preview_text(&action.interpreter)
        );
    }
    if !action.path.trim().is_empty() {
        return preview_text(&action.path);
    }
    if !action.url.trim().is_empty() {
        return preview_text(&action.url);
    }
    if !action.script_body.trim().is_empty() {
        return preview_text(&action.script_body);
    }
    String::from("未配置描述")
}

pub(super) fn preview_text(text: &str) -> String {
    let compact = text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string();
    if compact.len() > 120 {
        format!("{}…", &compact[..120])
    } else {
        compact
    }
}

pub(super) fn result_block_text(text: &str) -> String {
    if text.trim().is_empty() {
        String::from("(空)")
    } else {
        text.to_string()
    }
}

pub(super) fn icon_for_action(action: &QuickAction) -> String {
    if !action.icon.trim().is_empty() {
        return action.icon.clone();
    }
    match action.kind {
        crate::model::ActionKind::Script => String::from("⌘"),
        crate::model::ActionKind::OpenPath => String::from("📁"),
        crate::model::ActionKind::OpenUrl => String::from("🌐"),
    }
}

pub(super) fn feedback_label(mode: FeedbackMode) -> &'static str {
    match mode {
        FeedbackMode::Silent => "静默",
        FeedbackMode::Popup => "弹窗",
        FeedbackMode::Notification => "通知",
    }
}

pub(super) fn run_status_label(status: RunStatus) -> &'static str {
    match status {
        RunStatus::Success => "成功",
        RunStatus::Failed => "失败",
        RunStatus::Timeout => "超时",
        RunStatus::Stopped => "已停止",
        RunStatus::Error => "错误",
    }
}

pub(super) fn result_meta_text(run: &QuickRun) -> String {
    let mut parts = vec![run_status_label(run.status).to_string()];
    if let Some(code) = run.exit_code {
        parts.push(format!("exit {code}"));
    }
    parts.push(format!("{} ms", run.duration_ms));
    parts.push(run.started_at.clone());
    parts.join("  ·  ")
}

pub(super) fn run_status_color(status: RunStatus, theme: &RowTheme) -> gpui::Hsla {
    match status {
        RunStatus::Success => theme.success.into(),
        RunStatus::Timeout => theme.warning.into(),
        RunStatus::Stopped => theme.text_secondary,
        RunStatus::Failed | RunStatus::Error => theme.danger.into(),
    }
}
