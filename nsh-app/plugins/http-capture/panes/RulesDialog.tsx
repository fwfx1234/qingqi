// 规则层弹层（设计稿 s06c）：断点 / 重写 / Map Local / 拦截 / 弱网 / 重放。
//
// 外壳只管遮罩、标题、页签；表单 / 规则表 / 弱网 / 重放各自一个文件。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import { RuleForm } from "./RuleForm";
import { RuleTable } from "./RuleTable";
import type { CaptureModel, RuleTab } from "../model";

/** 六个页签（顺序即展示顺序）。 */
const TABS: [RuleTab, string][] = [
  ["breakpoint", "断点"],
  ["rewrite", "重写"],
  ["mock", "Map Local"],
  ["block", "拦截"],
  ["delay", "弱网"],
  ["replay", "重放"],
];

/** 弱网预设：延迟毫秒，0 表示关闭。 */
const DELAYS: [number, string][] = [
  [0, "关闭"],
  [300, "2G"],
  [150, "3G"],
  [40, "4G"],
];

/** 规则层弹层。 */
export function RulesDialog(props: { model: CaptureModel }) {
  const model = props.model;
  const isRuleTab = () =>
    model.ruleTab() === "breakpoint" || model.ruleTab() === "rewrite" || model.ruleTab() === "mock" || model.ruleTab() === "block";
  return (
    <If when={model.rulesOpen()}>
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
        class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
        onPress={model.closeRules}
      >
        <View
          testID="capture-rules"
          class="w-[720px] gap-3 rounded-[14px] border border-border bg-card p-[20px] shadow-2xl"
          onPress={() => {}}
        >
          <View class="flex-row items-center gap-2">
            <Text class="text-[15px] leading-[22px] font-semibold text-foreground">
              规则层 · 断点 / 重写 / Mock / 拦截 / 弱网
            </Text>
            <View class="flex-1" />
            <Text class="text-[10.5px] text-ink-3">esc 关闭</Text>
            <TextButton label="清空全部规则" tone="danger" onPress={() => void model.clearRules()} />
            <TextButton label="关闭" tone="muted" onPress={model.closeRules} />
          </View>

          <View class="flex-row items-center gap-3 border-b border-border pb-2">
            <Each of={TABS} key={(pair) => pair[0]}>
              {(pair) => (
                <Text
                  testID={`rule-tab-${pair()[0]}`}
                  class="text-[11px]"
                  classList={{
                    "font-semibold text-primary": model.ruleTab() === pair()[0],
                    "text-ink-2": model.ruleTab() !== pair()[0],
                  }}
                  onPress={() => model.ruleTab.set(pair()[0])}
                >
                  {pair()[1]}
                </Text>
              )}
            </Each>
            <View class="flex-1" />
          </View>

          <If when={isRuleTab()}>
            <RuleForm model={model} />
            <RuleTable model={model} />
          </If>

          {/* 弱网：延迟预设直接写进引擎，转发前统一 sleep。 */}
          <If when={model.ruleTab() === "delay"}>
            <View class="gap-2">
              <View class="flex-row items-center gap-2">
                <Each of={DELAYS} key={(pair) => pair[0]}>
                  {(pair) => (
                    <Text
                      testID={`delay-${pair()[0]}`}
                      class="rounded-(--radius-control) border border-border px-2.5 py-1 text-[10.5px]"
                      classList={{
                        "font-semibold text-primary": model.delayMs() === pair()[0],
                        "text-ink-2": model.delayMs() !== pair()[0],
                      }}
                      onPress={() => void model.setDelay(pair()[0])}
                    >
                      {pair()[1]}
                    </Text>
                  )}
                </Each>
                <View class="flex-1" />
                <Text class="text-[10px] text-ink-3">{`当前：${model.delayMs() > 0 ? `${model.delayMs()} ms` : "未开启"}`}</Text>
              </View>
              <Text class="text-[10.5px] leading-[16px] text-ink-2">
                延迟作用在转发前，所有命中代理的请求都按这个值排队；抓包记录里的耗时也会包含这段等待。
              </Text>
            </View>
          </If>

          {/* 重放：用宿主 HTTP 客户端按次数与间隔重发当前选中请求。 */}
          <If when={model.ruleTab() === "replay"}>
            <View class="gap-2">
              <View class="flex-row items-center gap-2">
                <Input
                  testID="replay-count"
                  value={model.replayCount()}
                  onChange={({ value }) => model.replayCount.set(value)}
                  class="w-16 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
                />
                <Text class="text-[10px] text-ink-3">次</Text>
                <Input
                  testID="replay-gap"
                  value={model.replayGap()}
                  onChange={({ value }) => model.replayGap.set(value)}
                  class="w-20 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
                />
                <Text class="text-[10px] text-ink-3">ms 间隔</Text>
                <TextButton label="开始重放" onPress={() => void model.replay()} />
                <Text class="text-[10px] text-ink-2">{model.replayState()}</Text>
              </View>
              <Text class="text-[10.5px] leading-[16px] text-ink-2">
                {model.current()
                  ? `目标：${model.current()?.method} ${model.current()?.scheme}://${model.current()?.host}${model.current()?.path}`
                  : "先在左侧列表里选一条请求，再来这里重放。"}
              </Text>
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}
