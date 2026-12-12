// 主题选择控件：通用页内嵌与独立外观页共用同一份 Segmented 与说明行。
//
// 两处历史文案不同（端到端测试依赖），用 variant 保留原文案而不是复制整段控件。
import { Text, colorScheme } from "nsh";
import { patchPrefs, prefs } from "../../core/prefs";
import { Segmented, SettingRow } from "../../ui/Controls";

/** 主题选择的两种展示场景：通用页内嵌 / 独立外观页。 */
export type ThemeControlsVariant = "general" | "appearance";

/** 主题模式与配色选择。prefs 在 JSX 内读取，保证切换后立即重绘。 */
export function ThemeControls(props: { variant: ThemeControlsVariant }) {
  const general = props.variant === "general";
  return (
    <>
      <SettingRow label="主题模式" hint={general ? undefined : "跟随系统会在系统切换外观时自动变化"}>
        <Segmented
          value={prefs().themeMode}
          options={[
            { value: "system", label: "跟随系统" },
            { value: "light", label: "浅色" },
            { value: "dark", label: "深色" },
          ]}
          onChange={(value) => patchPrefs({ themeMode: value })}
        />
      </SettingRow>
      <SettingRow
        label="主题配色"
        hint={
          general
            ? `当前系统外观：${colorScheme() === "dark" ? "深色" : "浅色"} · 切换后立即生效，无需重启`
            : "静默仪器：青瓷主色 + 暖纸背景"
        }
        last
      >
        <Text class="text-[11px] text-ink-3">{general ? "静默仪器" : "青瓷 #3E7C74 · 暖纸 #F8F6F2"}</Text>
      </SettingRow>
    </>
  );
}
