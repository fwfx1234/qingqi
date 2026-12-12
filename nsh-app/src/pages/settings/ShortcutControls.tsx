// 全局快捷键控件：通用页内嵌与独立快捷键页共用输入、校验与恢复默认。
//
// 两处历史文案不同（端到端测试依赖），用 variant 保留原文案而不是复制整段控件。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { formatShortcut, patchPrefs, prefs } from "../../core/prefs";
import { SettingRow, TextButton } from "../../ui/Controls";
import type { SettingsModel } from "./types";

/** 快捷键输入的两种展示场景：通用页内嵌 / 独立快捷键页。 */
export type ShortcutControlsVariant = "general" | "shortcut";

/** 全局快捷键输入。 */
export function ShortcutControls(props: { model: SettingsModel; variant: ShortcutControlsVariant }) {
  const model = props.model;
  const standalone = props.variant === "shortcut";
  return (
    <>
      <SettingRow label="打开启动器" hint={standalone ? "在任何应用前台都能唤起" : undefined}>
        <Input
          value={prefs().launcherKey}
          onChange={({ value }) => patchPrefs({ launcherKey: value })}
          onBlur={() => model.updateShortcut("launcherKey", prefs().launcherKey)}
          class="w-52 rounded-(--radius-control) border border-primary bg-card px-3 py-1.5 text-[11px] text-foreground"
        />
      </SettingRow>
      <SettingRow
        label="剪贴板历史"
        hint={standalone ? "打开剪贴板窗口并聚焦" : "Alt + V 被腾讯会议占用，当前未生效"}
      >
        <Input
          value={prefs().clipboardKey}
          onChange={({ value }) => patchPrefs({ clipboardKey: value })}
          onBlur={() => model.updateShortcut("clipboardKey", prefs().clipboardKey)}
          class="w-52 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11px] text-foreground"
        />
      </SettingRow>
      <If when={standalone}>
        <SettingRow label="当前显示" last>
          <Text class="text-[11px] text-ink-3">
            {formatShortcut(prefs().launcherKey)} · {formatShortcut(prefs().clipboardKey)}
          </Text>
        </SettingRow>
      </If>
      <If when={standalone}>
        <TextButton label="恢复默认快捷键" onPress={model.resetShortcuts} />
      </If>
      <If when={!standalone}>
        <View class="flex-row items-center justify-end pt-1">
          <TextButton label="恢复默认" onPress={model.resetShortcuts} />
        </View>
      </If>
    </>
  );
}
