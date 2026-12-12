// 通用分类：启动行为、主题与快捷键的快速入口。
// 主题 / 快捷键的具体控件来自 shared，通用页与独立分类复用同一份实现。
import { View } from "nsh";
import { patchPrefs, prefs } from "../../core/prefs";
import { SectionTitle, SettingRow, Segmented, Toggle } from "../../ui/Controls";
import { ShortcutControls } from "./ShortcutControls";
import { ThemeControls } from "./ThemeControls";
import type { SettingsModel } from "./types";

/** 通用设置。 */
export function GeneralSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle title="通用" hint="改动立即写入系统与本机配置" />
      <SettingRow label="开机自启动" hint="登录 macOS 后自动启动 QingQi">
        <Toggle checked={model.autoStart()} label="开机自启动" onChange={model.setAutoStart} />
      </SettingRow>
      <SettingRow label="关闭启动器时保留插件窗口">
        <Toggle
          checked={prefs().keepPluginWindows}
          label="保留插件窗口"
          onChange={(next) => patchPrefs({ keepPluginWindows: next })}
        />
      </SettingRow>
      <SettingRow label="主窗口关闭时" hint="点红色交通灯或按 ⌘W 时的行为">
        <Segmented
          value={prefs().closeBehavior}
          options={[
            { value: "最小化到托盘", label: "最小化到托盘" },
            { value: "保持运行", label: "保持运行" },
            { value: "退出应用", label: "退出应用" },
          ]}
          onChange={(value) => patchPrefs({ closeBehavior: value })}
        />
      </SettingRow>

      <SectionTitle title="主题与外观" />
      <ThemeControls variant="general" />

      <SectionTitle title="快捷键" />
      <ShortcutControls model={model} variant="general" />
    </View>
  );
}
