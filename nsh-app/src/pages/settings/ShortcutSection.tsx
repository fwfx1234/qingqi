// 快捷键分类：只展示全局热键；控件与通用页共用 ShortcutControls。
import { View } from "nsh";
import { SectionTitle } from "../../ui/Controls";
import { ShortcutControls } from "./ShortcutControls";
import type { SettingsModel } from "./types";

/** 全局快捷键。 */
export function ShortcutSection(props: { model: SettingsModel }) {
  return (
    <View class="gap-1">
      <SectionTitle title="全局快捷键" hint="格式：alt+space、mod+shift+k；保存后立即注册" />
      <ShortcutControls model={props.model} variant="shortcut" />
    </View>
  );
}
