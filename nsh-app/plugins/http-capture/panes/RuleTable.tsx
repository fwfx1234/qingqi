// 规则表：断点 / 重写 / Mock / 拦截共用一张表，按页签过滤；断点命中后的处置条也在这里。
import { Text, View } from "nsh";
import { TextButton } from "../../../src/ui/Controls";
import type { CaptureModel } from "../model";

/** 规则表 + 挂起队列。 */
export function RuleTable(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <>
      <View class="gap-1">
        <View class="flex-row items-center gap-2 border-b border-border pb-1">
          <Text class="w-10 text-[10px] text-ink-3">启用</Text>
          <Text class="flex-1 text-[10px] text-ink-3">匹配 URL</Text>
          <Text class="w-14 text-[10px] text-ink-3">方法</Text>
          <Text class="w-24 text-[10px] text-ink-3">命中</Text>
          <Text class="w-28 text-[10px] text-ink-3">动作</Text>
        </View>
        <If when={model.rulesOf(model.ruleTab()).length === 0}>
          <Text class="py-3 text-[10.5px] text-ink-3">还没有规则。填好匹配串后点上面的按钮新增。</Text>
        </If>
        <Each of={model.rulesOf(model.ruleTab())} key={(rule) => rule.id}>
          {(rule) => (
            <View testID={`rule-row-${rule().id}`} class="flex-row items-center gap-2 border-b border-border py-1">
              <Text
                testID={`rule-toggle-${rule().id}`}
                class="w-10 text-[11px]"
                classList={{ "text-primary": rule().enabled, "text-ink-3": !rule().enabled }}
                onPress={() => void model.toggleRule(rule())}
              >
                {rule().enabled ? "☑ 开" : "☐ 关"}
              </Text>
              <Text class="flex-1 font-mono text-[10.5px] text-foreground" style={{ numberOfLines: 1 }}>
                {rule().kind === "rewrite"
                  ? `${rule().pattern} → ${rule().target}`
                  : rule().kind === "mock"
                    ? `${rule().pattern} → ${rule().status} ${rule().body}`
                    : rule().pattern}
              </Text>
              <Text class="w-14 text-[10px] text-ink-2">{rule().method || "任意"}</Text>
              <Text class="w-24 text-[10px] text-ink-3">
                {rule().hits > 0 ? `已命中 ${rule().hits} 次` : "待命中"}
              </Text>
              <View class="w-28 flex-row items-center gap-2">
                <TextButton label="删除" tone="danger" onPress={() => void model.removeRule(rule())} />
              </View>
            </View>
          )}
        </Each>
      </View>

      {/* 断点命中后在这里处置，超过 60 秒会自动放行。 */}
      <If when={model.ruleTab() === "breakpoint" && model.held().length > 0}>
        <View class="gap-1 rounded-(--radius-control) bg-[#FBF3E6] p-2">
          <Each of={model.held()} key={(item) => item.id}>
            {(item) => (
              <View class="gap-1">
                <Text class="font-mono text-[10.5px] text-warning">{`${item().method} ${item().url}`}</Text>
                <View class="flex-row items-center gap-2">
                  <TextButton label="放行" onPress={() => void model.decide(item(), "continue")} />
                  <TextButton label="中断" tone="danger" onPress={() => void model.decide(item(), "abort")} />
                  <TextButton label="改写回包" tone="muted" onPress={() => void model.decide(item(), "mock")} />
                  <Text class="text-[10px] text-ink-3">60 秒未处置自动放行</Text>
                </View>
              </View>
            )}
          </Each>
        </View>
      </If>
    </>
  );
}
