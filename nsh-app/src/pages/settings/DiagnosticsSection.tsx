// 开发诊断分类：运行状态、诊断报告复制与重新检测。
// 报告内容与四项检测都在 use-settings，本文件只展示并转发按钮。
import { Text, View } from "nsh";
import process from "process";
import { formatShortcut } from "../../core/prefs";
import { shortcutStatus } from "../../core/shortcuts";
import { SectionTitle, SettingRow, TextButton } from "../../ui/Controls";
import { control } from "../../ui/theme";
import { Button } from "nsh/base";
import type { SettingsModel } from "./types";

/** 开发诊断。 */
export function DiagnosticsSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle title="开发诊断" hint="运行状态与可分享的诊断信息" />
      <SettingRow label="插件">
        <Text class="text-[11px] text-ink-2">
          {model.pluginList().length} 个 · 启用 {model.enabledCount()}
        </Text>
      </SettingRow>
      <SettingRow label="已注册快捷键">
        <Text class="text-[11px] text-ink-2">
          {shortcutStatus()
            .map(
              (item) =>
                `${item.action === "launcher" ? "启动器" : "剪贴板"}: ${item.active ? formatShortcut(item.active) : "未注册"}${item.active && item.active !== item.preferred ? "（备选）" : ""}`
            )
            .join(" · ") || "注册中…"}
        </Text>
      </SettingRow>
      <SettingRow label="存储">
        <Text class="text-[11px] text-ink-2">{model.storageKeys()} 项配置</Text>
      </SettingRow>
      <SettingRow label="应用索引" last>
        <Text class="text-[11px] text-ink-2">{model.apps().count} 个应用</Text>
      </SettingRow>
      <View class="flex-row items-center gap-4 pt-2">
        <Button onPress={model.copyDiagnostics} class={control.button}>
          <Text class="text-primary-foreground">复制诊断信息</Text>
        </Button>
        <TextButton label="打开日志" tone="muted" onPress={() => model.openPath(process.logFile ?? "")} />
        <TextButton label="重新检测" tone="muted" onPress={model.recheck} />
      </View>
    </View>
  );
}
