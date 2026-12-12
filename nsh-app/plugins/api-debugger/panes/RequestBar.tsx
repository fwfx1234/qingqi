// 请求行：方法徽标（点击轮换）+ URL 输入（回车发送）+ 发送按钮。
import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { control } from "../../../src/ui/theme";
import type { ApiModel } from "../model";

/** 请求行。 */
export function RequestBar(props: { model: ApiModel }) {
  const { workspace, sender } = props.model;
  return (
    <View class="flex-row items-center gap-2 border-b border-border px-4 py-3">
      <View class="rounded-(--radius-control) bg-accent px-2 py-1.5">
        <Text class="text-[11px] font-semibold text-primary" onPress={workspace.cycleMethod}>
          {workspace.current().method}
        </Text>
      </View>
      <Input
        value={workspace.current().url}
        onChange={({ value }) => workspace.update({ url: value })}
        onSubmit={sender.send}
        testID="api-url"
        class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 font-mono text-[11px] text-foreground"
      />
      <Button onPress={sender.send} class={control.button} disabled={sender.sending()}>
        <Text class="text-primary-foreground">{sender.sending() ? "发送中…" : "发送"}</Text>
      </Button>
    </View>
  );
}
