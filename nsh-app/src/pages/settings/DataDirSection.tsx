// 数据目录分类：路径展示、Finder 打开、导出配置与复制路径。
// 导出 / 复制这类带 IO 的动作在 use-settings，本文件只渲染并转发。
import { Text, View } from "nsh";
import process from "process";
import { Button } from "nsh/base";
import { paths } from "../../core/paths";
import { SectionTitle, SettingRow, TextButton } from "../../ui/Controls";
import { control } from "../../ui/theme";
import type { SettingsModel } from "./types";

/** 数据目录。 */
export function DataDirSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle title="数据目录" hint="本机路径；按钮会用 Finder / 资源管理器打开" />
      <SettingRow label="配置" hint={paths.root}>
        <TextButton label="打开" tone="muted" onPress={() => model.openPath(paths.root)} />
      </SettingRow>
      <SettingRow label="日志" hint={process.logFile ?? "（日志写入系统控制台）"}>
        <TextButton label="打开" tone="muted" onPress={() => model.openPath(process.logFile ?? "")} />
      </SettingRow>
      <SettingRow label="剪贴板图片" hint={paths.clipboard}>
        <TextButton label="打开" tone="muted" onPress={() => model.openPath(paths.clipboard)} />
      </SettingRow>
      <SettingRow label="本地键值条目" hint="NSH Storage，上限 5 MB" last>
        <Text class="text-[11px] text-ink-3">{model.storageKeys()} 项</Text>
      </SettingRow>
      <View class="flex-row items-center gap-4 pt-2">
        <Button onPress={model.exportConfig} class={control.button}>
          <Text class="text-primary-foreground">导出配置</Text>
        </Button>
        <TextButton label="复制路径" tone="muted" onPress={model.copyDataDir} />
      </View>
    </View>
  );
}
