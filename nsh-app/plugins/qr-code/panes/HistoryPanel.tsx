// 历史覆盖层：生成态与识别态共用一份记录，最多 30 条。
//
// 列表只读模型；点整行恢复并重新生成，点「删除」按索引移除。
import { Scroll, Text, View } from "nsh";
import { BtnText, Pill } from "../../../src/ui/kit";
import type { QrModel } from "../model";
import { clockOf } from "../format";
import { HISTORY_LIMIT } from "../types";

/** 历史覆盖层。 */
export function HistoryPanel(props: { model: QrModel }) {
  const { tab, history, qr, forget, back } = props.model;

  return (
    <If when={tab() === "history"}>
      <View class="absolute inset-0 flex-col bg-background">
        <View class="h-9 shrink-0 flex-row items-center gap-3 border-b border-border px-4">
          <Text class="text-[12px] leading-[19px] font-semibold text-foreground">历史</Text>
          <Text class="text-[11px] leading-[16px] text-ink-3">{`${history.history().length} / ${HISTORY_LIMIT}`}</Text>
          <View class="flex-1" />
          <BtnText label="返回" onPress={back} />
        </View>
        <Scroll class="flex-1">
          <View class="px-4 py-2">
            <If when={history.history().length === 0}>
              <View class="items-center gap-1 py-14">
                <Text class="text-[13px] leading-[19px] font-semibold text-foreground">还没有历史</Text>
                <Text class="text-[11px] leading-[16px] text-ink-2">生成或识别过的内容会出现在这里，最多保留 30 条</Text>
              </View>
            </If>
            <Each of={history.history()} key={(item) => `${item.at}-${item.text}`}>
              {(item, index) => (
                <View
                  class="flex-row items-center gap-3 border-b border-border py-[7px]"
                  onPress={() => void qr.restore(item())}
                >
                  <Pill text={item().from === "scan" ? "识别" : "生成"} />
                  <Text class="flex-1 font-mono text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                    {item().text}
                  </Text>
                  <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">
                    {`${clockOf(item().at)} · ${item().ec} · ${item().size}px`}
                  </Text>
                  <BtnText label="删除" tone="danger" onPress={() => forget(index())} />
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </View>
    </If>
  );
}
