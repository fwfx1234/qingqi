// 来源条：添加图片、格式提示、输出目录与打开按钮。
import { Text, View } from "nsh";
import { Btn, BtnText } from "../../../src/ui/kit";
import type { ImageCompressModel } from "../model";

/** 来源条。 */
export function SourceBar(props: { model: ImageCompressModel }) {
  const { settings, queue, qingqi } = props.model;

  return (
    <View class="h-[46px] shrink-0 flex-row items-center gap-2.5 border-b border-border px-3.5">
      <Btn label="＋ 添加图片" compact onPress={() => void queue.addFiles()} testID="image-add" />
      <Text class="text-[11px] leading-[16px] text-ink-3">支持 PNG / JPEG / WebP · 最大 6000px</Text>
      <View class="flex-1" />
      <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
        {`输出目录：${settings.dir()}`}
      </Text>
      <BtnText label="打开" tone="muted" onPress={() => void qingqi?.app.openExternal(settings.dir())} />
    </View>
  );
}
