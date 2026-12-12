// 主题与外观分类：只展示主题选择；控件与通用页共用 ThemeControls。
import { View, colorScheme } from "nsh";
import { SectionTitle } from "../../ui/Controls";
import { ThemeControls } from "./ThemeControls";

/** 主题与外观。 */
export function AppearanceSection() {
  return (
    <View class="gap-1">
      <SectionTitle title="外观" hint={`当前系统外观：${colorScheme() === "dark" ? "深色" : "浅色"}`} />
      <ThemeControls variant="appearance" />
    </View>
  );
}
