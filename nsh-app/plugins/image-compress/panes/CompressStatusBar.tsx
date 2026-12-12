// 底部状态栏：队列汇总、临时提示、当前参数与清空列表。
import { Text, View } from "nsh";
import { BtnText, Pill } from "../../../src/ui/kit";
import type { ImageCompressModel } from "../model";
import { sizeLabel } from "../format";

/** 状态栏。 */
export function CompressStatusBar(props: { model: ImageCompressModel }) {
  const { queue, settings } = props.model;

  return (
    <View class="h-[26px] shrink-0 flex-row items-center gap-3 border-t border-border bg-secondary px-3.5">
      <View class="flex-row items-center gap-1.5">
        <View class="h-[5px] w-[5px] rounded-full bg-primary" />
        <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
          {`${queue.items().length} 张 · ${sizeLabel(queue.totals().original)} → ${sizeLabel(queue.totals().compressed)} · 节省 ${queue.totals().saved}%`}
        </Text>
      </View>
      <View class="flex-1" />
      <If when={queue.notice()}>
        <Pill text={queue.notice()} tone="acc" />
      </If>
      <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
        {settings.settingsLabel()}
      </Text>
      <BtnText label="清空列表" tone="danger" onPress={queue.clear} />
    </View>
  );
}
