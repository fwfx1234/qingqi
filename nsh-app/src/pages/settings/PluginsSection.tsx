// 插件管理分类：插件清单、启用开关、来源与打开入口。
// 状态与动作由 SettingsModel 提供，本文件只渲染与转发事件。
import { Text, View } from "nsh";
import { isPluginEnabled, setPluginEnabled } from "../../core/prefs";
import { paths } from "../../core/paths";
import { openPluginWindow } from "../../core/runtime";
import { SectionTitle, SettingRow, TextButton, Toggle } from "../../ui/Controls";
import type { SettingsModel } from "./types";

/** 插件管理。 */
export function PluginsSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle
        title="插件"
        hint={`已安装 ${model.pluginList().length} · 启用 ${model.enabledCount()} · 停用 ${model.pluginList().length - model.enabledCount()}`}
        right={<TextButton label="打开插件目录" tone="muted" onPress={() => model.openPath(paths.plugins)} />}
      />
      <Each of={model.pluginList()} key={(plugin) => plugin.id}>
        {(plugin) => (
          <SettingRow
            label={plugin().name}
            hint={`${plugin().builtin ? "核心插件" : "扩展插件"} · ${plugin().kind === "window" ? "独立窗口" : "内联"} · ${plugin().hint}`}
          >
            <Text
              class="text-[10px]"
              classList={{ "text-ink-3": isPluginEnabled(plugin().id), "text-destructive": !isPluginEnabled(plugin().id) }}
            >
              {isPluginEnabled(plugin().id) ? "已启用" : "已停用"}
            </Text>
            <Toggle
              checked={isPluginEnabled(plugin().id)}
              label={`启用 ${plugin().name}`}
              onChange={(next) => {
                setPluginEnabled(plugin().id, next);
                model.notice.set(`${plugin().name}${next ? "已启用" : "已停用"}`);
              }}
            />
            <TextButton label="打开" tone="muted" onPress={() => openPluginWindow(plugin().id)} />
          </SettingRow>
        )}
      </Each>
    </View>
  );
}
