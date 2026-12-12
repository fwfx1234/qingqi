// 顶部：多行链接输入、粘贴、开始下载与设置面板开关。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import { control } from "../../../src/ui/theme";
import type { DownloadModel } from "../model";

/** 批量输入条。 */
export function BatchBar(props: { model: DownloadModel }) {
  const model = props.model;
  const downloads = model.downloads;
  return (
    <View class="flex-row items-center gap-2 border-b border-border px-4 py-2.5">
      <Input
        value={downloads.input()}
        onChange={({ value }) => downloads.input.set(value)}
        multiline
        placeholder="粘贴下载链接，支持多行批量导入"
        class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11px] text-foreground"
      />
      <TextButton label="粘贴" tone="muted" onPress={() => void downloads.paste()} />
      <View class={control.button} onPress={() => void downloads.addBatch()}>
        <Text class="text-[11px] text-primary-foreground">开始下载</Text>
      </View>
      <TextButton
        label="设置"
        tone="muted"
        onPress={() => model.settings.settingsOpen.set(!model.settings.settingsOpen())}
      />
    </View>
  );
}
