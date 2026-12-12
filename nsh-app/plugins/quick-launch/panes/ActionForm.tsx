// 动作表单：类型、命令 / URL、参数、工作目录、环境变量、关键词与启动器可见性。
//
// 折叠状态只影响本面板，没必要放进全局模型；表单字段统一走 actions.patch 落盘。
import { Text, View, signal } from "nsh";
import { Input } from "nsh/base";
import { BtnText, FormRow, SecLabel, Switch } from "../../../src/ui/kit";
import type { Kind } from "../types";
import type { QuickModel } from "../model";

/** 类型切换的顺序（也是设计稿里四个分段按钮的顺序）。 */
const KINDS: Kind[] = ["shell", "python", "node", "url"];

export function ActionForm(props: { model: QuickModel }) {
  const actions = props.model.actions;
  const collapsed = signal(false);

  return (
    <View class="shrink-0 border-b border-border px-3.5 py-2.5">
      <View class="flex-row items-center gap-2">
        <SecLabel text="动作表单" />
        <BtnText
          label={collapsed() ? "⌄ 展开" : "⌃ 折叠"}
          tone="muted"
          onPress={() => collapsed.set(!collapsed())}
          testID="quick-fold"
        />
      </View>
      <If when={!collapsed()}>
        <View class="mt-1.5 flex-row gap-3">
          <View class="flex-1 gap-1.5">
            <FormRow label="类型" w={64}>
              <View class="flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px]">
                <Each of={KINDS} key={(kind) => kind}>
                  {(kind) => (
                    <View
                      class="shrink-0 rounded-[4px] px-2 py-[2px]"
                      classList={{ "bg-card shadow-sm": actions.current().kind === kind() }}
                      onPress={() => actions.patch({ kind: kind() })}
                      testID={`quick-kind-${kind()}`}
                    >
                      <Text
                        class="text-[11px] leading-[16px]"
                        classList={{
                          "text-foreground": actions.current().kind === kind(),
                          "text-ink-2": actions.current().kind !== kind(),
                        }}
                      >
                        {kind()}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            </FormRow>
            <FormRow label="命令 / URL" w={64}>
              <Input
                value={actions.current().command}
                onChange={(e: { value: string }) => actions.patch({ command: e.value })}
                class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                testID="quick-command"
              />
            </FormRow>
            <FormRow label="参数" w={64}>
              <Input
                value={actions.current().params}
                onChange={(e: { value: string }) => actions.patch({ params: e.value })}
                class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                testID="quick-params"
              />
            </FormRow>
          </View>
          <View class="flex-1 gap-1.5">
            <FormRow label="工作目录" w={64}>
              <Input
                value={actions.current().cwd}
                onChange={(e: { value: string }) => actions.patch({ cwd: e.value })}
                class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                testID="quick-cwd"
              />
            </FormRow>
            <FormRow label="环境变量" w={64}>
              <Input
                value={actions.current().env}
                onChange={(e: { value: string }) => actions.patch({ env: e.value })}
                placeholder="KEY=value KEY2=value2"
                class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                testID="quick-env"
              />
            </FormRow>
            <FormRow label="关键词" w={64}>
              <Input
                value={actions.current().keywords}
                onChange={(e: { value: string }) => actions.patch({ keywords: e.value })}
                class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                testID="quick-keywords"
              />
            </FormRow>
          </View>
        </View>
        <View class="mt-1.5 flex-row items-center gap-3">
          <FormRow label="启动器可见" w={64}>
            <Switch
              checked={actions.current().visible}
              label="启动器可见"
              onChange={(next) => actions.patch({ visible: next })}
            />
          </FormRow>
          <Text class="text-[11px] leading-[16px] text-ink-3">在 ⌥Space 搜索中显示</Text>
        </View>
      </If>
    </View>
  );
}
