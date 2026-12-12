// 响应面板：状态摘要 + Body / Headers / 耗时三个页签。
import { Scroll, Text, View } from "nsh";
import { EmptyState, TextButton } from "../../../src/ui/Controls";
import { formatBytes } from "../../../src/ui/format";
import type { ApiModel } from "../model";

const TABS = [
  { id: "body", label: "Body" },
  { id: "headers", label: "Headers" },
  { id: "time", label: "耗时" },
];

/** 响应面板。 */
export function ResponsePane(props: { model: ApiModel }) {
  const { workspace, sender } = props.model;
  const response = () => sender.response();

  return (
    <View class="flex-1 flex-col overflow-hidden">
      <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
        <Text class="text-[11px] font-semibold text-foreground">响应</Text>
        <Each of={TABS} key={(item) => item.id}>
          {(item) => (
            <Text
              class="text-[11px]"
              classList={{
                "font-semibold text-primary": sender.responseTab() === item().id,
                "text-ink-2": sender.responseTab() !== item().id,
              }}
              onPress={() => sender.responseTab.set(item().id)}
            >
              {item().label}
            </Text>
          )}
        </Each>
        <View class="flex-1" />
        <If when={response()}>
          <Text
            class="text-[11px]"
            classList={{
              "text-success": (response()?.status ?? 0) < 400,
              "text-destructive": (response()?.status ?? 0) >= 400,
            }}
          >
            {response()!.status} {response()!.statusText} · {response()!.time}ms ·{" "}
            {formatBytes(response()!.size)}
          </Text>
          <TextButton label="格式化" tone="muted" onPress={sender.formatResponse} />
        </If>
      </View>

      <Scroll class="flex-1 px-4 py-3">
        <If when={!response()}>
          <EmptyState symbol="⇢" title="还没有响应" hint="填写地址后点「发送」，或按 URL 输入框的回车" />
        </If>

        <If when={response() && sender.responseTab() === "body"}>
          <Text class="font-mono text-[11px] leading-5 text-foreground">{response()!.body}</Text>
        </If>

        <If when={response() && sender.responseTab() === "headers"}>
          <Each of={response()!.headers} key={(header) => header.key}>
            {(header) => (
              <View class="flex-row gap-3 border-b border-border py-1">
                <Text class="w-48 font-mono text-[10.5px] text-ink-3">{header().key}</Text>
                <Text class="flex-1 font-mono text-[10.5px] text-foreground">{header().value}</Text>
              </View>
            )}
          </Each>
        </If>

        <If when={response() && sender.responseTab() === "time"}>
          <View class="gap-1">
            <Text class="text-[11px] text-foreground">总耗时：{response()!.time} ms</Text>
            <Text class="text-[11px] text-ink-3">响应体：{formatBytes(response()!.size)}</Text>
            <Text class="text-[11px] text-ink-3">请求方式：{workspace.current().method}</Text>
            <Text class="text-[11px] text-ink-3">实际 URL：{workspace.current().url}</Text>
          </View>
        </If>
      </Scroll>
    </View>
  );
}
