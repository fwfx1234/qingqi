//! 动作编辑器状态构建与表单输入。

use gpui::{
    AppContext, Context, Entity, Window,
};
use qingqi_ui::components::input::InputState;

use super::*;

pub(super) fn build_editor_state(
    action: Option<QuickAction>,
    window: &mut Window,
    cx: &mut Context<QuickLaunchView>,
) -> ActionEditorState {
    let name_input = sheet_input(window, cx, "为该动作起一个名字", "");
    let description_input = sheet_input(window, cx, "可选描述", "");
    let args_input = sheet_input(window, cx, "--flag value", "");
    let cwd_input = sheet_input(window, cx, "可选，默认当前目录", "");
    let interpreter_input = sheet_input(window, cx, "如 /opt/homebrew/bin/ruby", "");
    let env_input = multiline_sheet_input(window, cx, "每行 KEY=VALUE", "");
    let keywords_input = sheet_input(window, cx, "逗号分隔，便于搜索", "");
    let prefixes_input = sheet_input(window, cx, "逗号分隔，如 ql, git", "");
    let icon_input = sheet_input(window, cx, "如：⌘ / 🌐 / 📁", "");
    let timeout_input = sheet_input(window, cx, "300", "300");

    if let Some(action) = action {
        let placeholder = editor_target_placeholder(action.kind, action.script_source);
        let target_input = editor_target_input(
            window,
            cx,
            action.kind,
            action.script_source,
            placeholder,
            "",
        );
        name_input.update(cx, |input, cx| input.reset_value(action.name.clone(), cx));
        description_input.update(cx, |input, cx| {
            input.reset_value(action.description.clone(), cx)
        });
        target_input.update(cx, |input, cx| {
            input.reset_value(
                match action.kind {
                    ActionKind::Script => match action.script_source {
                        ScriptSource::Inline => action.script_body.clone(),
                        ScriptSource::Path => action.path.clone(),
                    },
                    ActionKind::OpenPath => action.path.clone(),
                    ActionKind::OpenUrl => action.url.clone(),
                },
                cx,
            )
        });
        args_input.update(cx, |input, cx| {
            input.reset_value(join_shell_words(&action.args), cx)
        });
        cwd_input.update(cx, |input, cx| input.reset_value(action.cwd.clone(), cx));
        interpreter_input.update(cx, |input, cx| {
            input.reset_value(action.interpreter.clone(), cx)
        });
        env_input.update(cx, |input, cx| {
            input.reset_value(format_env_lines(&action.env), cx)
        });
        keywords_input.update(cx, |input, cx| {
            input.reset_value(action.keywords.join(", "), cx)
        });
        prefixes_input.update(cx, |input, cx| {
            input.reset_value(action.prefixes.join(", "), cx)
        });
        icon_input.update(cx, |input, cx| input.reset_value(action.icon.clone(), cx));
        timeout_input.update(cx, |input, cx| {
            input.reset_value(action.timeout_sec.to_string(), cx);
        });

        ActionEditorState {
            mode: ActionEditorMode::Edit(action.id),
            name_input,
            description_input,
            target_input,
            args_input,
            cwd_input,
            interpreter_input,
            env_input,
            keywords_input,
            prefixes_input,
            icon_input,
            timeout_input,
            kind: action.kind,
            script_type: action.script_type,
            script_source: action.script_source,
            feedback_mode: action.feedback_mode,
            enabled: action.enabled,
        }
    } else {
        let placeholder = editor_target_placeholder(ActionKind::Script, ScriptSource::Inline);
        let target_input = editor_target_input(
            window,
            cx,
            ActionKind::Script,
            ScriptSource::Inline,
            placeholder,
            "",
        );
        ActionEditorState {
            mode: ActionEditorMode::Create,
            name_input,
            description_input,
            target_input,
            args_input,
            cwd_input,
            interpreter_input,
            env_input,
            keywords_input,
            prefixes_input,
            icon_input,
            timeout_input,
            kind: ActionKind::Script,
            script_type: ScriptType::Shell,
            script_source: ScriptSource::Inline,
            feedback_mode: FeedbackMode::Notification,
            enabled: true,
        }
    }
}

pub(super) fn sheet_input(
    window: &mut Window,
    cx: &mut Context<QuickLaunchView>,
    placeholder: impl Into<String>,
    value: impl Into<String>,
) -> Entity<InputState> {
    let placeholder = placeholder.into();
    let value = value.into();
    cx.new(move |cx| {
        let mut input = InputState::new(window, cx);
        input.set_placeholder(placeholder.clone(), window, cx);
        input.reset_value(value.clone(), cx);
        input
    })
}

pub(super) fn editor_target_input(
    window: &mut Window,
    cx: &mut Context<QuickLaunchView>,
    kind: ActionKind,
    script_source: ScriptSource,
    placeholder: &str,
    value: impl Into<String>,
) -> Entity<InputState> {
    let placeholder = placeholder.to_string();
    let value = value.into();
    let is_inline_script = kind == ActionKind::Script && script_source == ScriptSource::Inline;
    cx.new(move |cx| {
        let mut input = if is_inline_script {
            InputState::new(window, cx)
                .multi_line(true)
                .searchable(true)
                .soft_wrap(true)
        } else {
            InputState::new(window, cx)
        };
        input.set_placeholder(placeholder.clone(), window, cx);
        input.reset_value(value.clone(), cx);
        input
    })
}

pub(super) fn multiline_sheet_input(
    window: &mut Window,
    cx: &mut Context<QuickLaunchView>,
    placeholder: impl Into<String>,
    value: impl Into<String>,
) -> Entity<InputState> {
    let placeholder = placeholder.into();
    let value = value.into();
    cx.new(move |cx| {
        let mut input = InputState::new(window, cx)
            .multi_line(true)
            .searchable(true)
            .soft_wrap(true);
        input.set_placeholder(placeholder.clone(), window, cx);
        input.reset_value(value.clone(), cx);
        input
    })
}
