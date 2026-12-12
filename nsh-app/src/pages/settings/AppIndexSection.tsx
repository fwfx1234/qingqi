// 应用索引分类：扫描结果、扫描范围与重建 / 清除缓存。
import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { SectionTitle, SettingRow, TextButton } from "../../ui/Controls";
import { control } from "../../ui/theme";
import type { SettingsModel } from "./types";

/** 应用索引。 */
export function AppIndexSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle title="应用索引" hint="启动器会搜索这里找到的 .app" />
      <SettingRow
        label="已索引应用"
        hint={`上次扫描 ${model.apps().at ? new Date(model.apps().at).toLocaleString("zh-CN", { hour12: false }) : "—"}`}
      >
        <Text class="text-[12px] font-semibold text-foreground">{model.apps().count} 个</Text>
      </SettingRow>
      <SettingRow label="扫描范围" hint="/Applications 与 ~/Applications" last>
        <Text class="text-[11px] text-ink-3">仅读取文件名，不读取应用内容</Text>
      </SettingRow>
      <View class="flex-row items-center gap-4 pt-2">
        <Button onPress={model.scanApps} class={control.button}>
          <Text class="text-primary-foreground">重建索引</Text>
        </Button>
        <TextButton
          label="清除缓存"
          tone="muted"
          onPress={() => {
            model.apps.set({ count: 0, at: 0 });
            model.notice.set("已清除索引缓存");
          }}
        />
      </View>
    </View>
  );
}
