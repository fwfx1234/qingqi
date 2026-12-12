// 运行历史：当前动作最近 8 条记录、成功 / 失败统计与清空入口。
//
// 只展示 use-runner 已经持久化的记录，不在这里做过滤以外的业务判断。
import { Text, View } from "nsh";
import { BtnText, MiniHead, SecLabel } from "../../../src/ui/kit";
import type { QuickModel } from "../model";
import { stampOf } from "../format";
import { HISTORY_LIMIT } from "../types";

export function RunHistory(props: { model: QuickModel }) {
  const runner = props.model.runner;

  return (
    <View class="shrink-0 border-b border-border px-3.5 py-2">
      <View class="flex-row items-center gap-2">
        <SecLabel text="运行历史" />
        <Text class="text-[11px] leading-[16px] text-success">{`成功 ${runner.runs().filter((r) => r.code === 0).length}`}</Text>
        <Text class="text-[11px] leading-[16px] text-ink-3">/</Text>
        <Text class="text-[11px] leading-[16px] text-destructive">{`失败 ${runner.runs().filter((r) => r.code !== 0).length}`}</Text>
        <View class="flex-1" />
        <BtnText label="清空历史" tone="danger" onPress={runner.clearHistory} />
      </View>
      <View class="mt-1">
        <MiniHead
          cols={[
            { label: "时间", w: 96 },
            { label: "动作" },
            { label: "exit 码", w: 64 },
            { label: "时长", w: 64 },
          ]}
        />
        <Each of={runner.runs().slice(0, HISTORY_LIMIT)} key={(record) => record.id}>
          {(record) => (
            <View class="flex-row items-center border-b border-border">
              <View class="w-[96px] px-2 py-[3px]">
                <Text class="font-mono text-[11px] leading-[19px] text-ink-2">{stampOf(record().at)}</Text>
              </View>
              <View class="flex-1 px-2 py-[3px]">
                <Text class="text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                  {record().actionName}
                </Text>
              </View>
              <View class="w-[64px] px-2 py-[3px]">
                <Text
                  class="font-mono text-[11px] leading-[19px]"
                  classList={{
                    "text-success": record().code === 0,
                    "text-destructive": record().code !== 0,
                  }}
                >
                  {record().code ?? "signal"}
                </Text>
              </View>
              <View class="w-[64px] px-2 py-[3px]">
                <Text class="text-[11px] leading-[19px] text-ink-2">{`${(record().duration / 1000).toFixed(1)} s`}</Text>
              </View>
            </View>
          )}
        </Each>
        <If when={runner.runs().length === 0}>
          <Text class="py-1 text-[11px] leading-[16px] text-ink-3">
            {`空态：运行一次后这里会显示最近 ${HISTORY_LIMIT} 条记录`}
          </Text>
        </If>
      </View>
    </View>
  );
}
