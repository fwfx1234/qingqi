// 新建规则表单：匹配串 + 方法 + 类型特有字段（重写目标 / Mock 状态码）+ 新增按钮。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { CaptureModel } from "../model";

/** 规则表单。 */
export function RuleForm(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <>
      <View class="flex-row items-center gap-2">
        <Input
          testID="rule-pattern"
          value={model.draftPattern()}
          onChange={({ value }) => model.draftPattern.set(value)}
          placeholder="*/v1/orders"
          class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
        />
        <Input
          testID="rule-method"
          value={model.draftMethod()}
          onChange={({ value }) => model.draftMethod.set(value.toUpperCase())}
          placeholder="方法（空=任意）"
          class="w-24 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
        />
        <If when={model.ruleTab() === "rewrite"}>
          <Input
            testID="rule-target"
            value={model.draftTarget()}
            onChange={({ value }) => model.draftTarget.set(value)}
            class="w-44 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] text-foreground"
          />
        </If>
        <If when={model.ruleTab() === "mock" || model.ruleTab() === "breakpoint"}>
          <Input
            testID="rule-status"
            value={model.draftStatus()}
            onChange={({ value }) => model.draftStatus.set(value)}
            class="w-14 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
          />
        </If>
        <TextButton
          label={
            model.ruleTab() === "breakpoint"
              ? "添加断点"
              : model.ruleTab() === "rewrite"
                ? "添加重写"
                : model.ruleTab() === "mock"
                  ? "添加 Mock"
                  : model.ruleTab() === "block"
                    ? "添加拦截"
                    : "保存"
          }
          onPress={() => {
            const tab = model.ruleTab();
            if (tab === "breakpoint" || tab === "rewrite" || tab === "mock" || tab === "block") {
              void model.addRule(tab);
            }
          }}
        />
      </View>

      <If when={model.ruleTab() === "mock"}>
        <Input
          testID="rule-body"
          value={model.draftBody()}
          onChange={({ value }) => model.draftBody.set(value)}
          multiline
          placeholder='{"code":0}'
          class="h-[64px] rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] text-foreground"
        />
      </If>

      <Text class="text-[10px] text-ink-3">规则只在本机生效 · 命中次数实时累计</Text>
    </>
  );
}
