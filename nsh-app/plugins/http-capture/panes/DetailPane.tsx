// 右侧详情（36%）：请求 / 响应 / Headers / 构造 四个页签 + 复制 cURL。
import { Scroll, Text, View } from "nsh";
import { EmptyState, TextButton } from "../../../src/ui/Controls";
import type { CaptureModel } from "../model";

/** 详情面板。 */
export function DetailPane(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <View class="w-[36%] flex-col border-l border-border">
      <View class="flex-row items-center gap-3 border-b border-border px-3 py-2">
        <Each of={["request", "response", "headers", "curl"]} key={(t) => t}>
          {(t) => (
            <Text
              class="text-[10px]"
              classList={{
                "font-semibold text-primary": model.detailTab() === t(),
                "text-ink-2": model.detailTab() !== t(),
              }}
              onPress={() => model.detailTab.set(t())}
            >
              {t() === "request" ? "请求" : t() === "response" ? "响应" : t() === "headers" ? "Headers" : "构造"}
            </Text>
          )}
        </Each>
        <View class="flex-1" />
        <TextButton label="复制 cURL" onPress={() => void model.copyCurl()} />
      </View>
      <Scroll class="flex-1 px-3 py-2">
        <If when={model.current()}>
          {(entry) => (
            <View class="gap-2">
              <View class="flex-row gap-2">
                <Text class="w-14 text-[10px] text-ink-3">概览</Text>
                <Text class="flex-1 text-[10px] text-ink-2">
                  {entry().scheme.toUpperCase()} · {entry().method} · {entry().host}
                </Text>
              </View>
              <If when={entry().note}>
                <Text class="rounded-(--radius-control) bg-[#FBF3E6] px-2 py-1 text-[10px] text-warning">
                  {entry().note}
                </Text>
              </If>
              <If when={model.detailTab() === "request"}>
                <Text class="text-[10px] text-ink-3">请求头</Text>
                <Text class="font-mono text-[10px] leading-4 text-foreground">{entry().requestHeaders}</Text>
                <If when={entry().requestBody}>
                  <Text class="mt-1 text-[10px] text-ink-3">请求体</Text>
                  <Text class="font-mono text-[10px] leading-4 text-foreground">{entry().requestBody}</Text>
                </If>
              </If>
              <If when={model.detailTab() === "response"}>
                <Text class="text-[10px] text-ink-3">响应体预览</Text>
                <Text class="font-mono text-[10px] leading-4 text-foreground">
                  {entry().responseBody || "（空，或为二进制内容）"}
                </Text>
              </If>
              <If when={model.detailTab() === "headers"}>
                <Text class="text-[10px] text-ink-3">响应头</Text>
                <Text class="font-mono text-[10px] leading-4 text-foreground">
                  {entry().responseHeaders || "（无）"}
                </Text>
              </If>
              <If when={model.detailTab() === "curl"}>
                <Text class="text-[10px] text-ink-3">复现命令</Text>
                <Text class="font-mono text-[10px] leading-4 text-foreground">
                  {`curl -X ${entry().method} '${entry().scheme}://${entry().host}${entry().path}'`}
                </Text>
                <Text class="mt-2 text-[10px] text-ink-3">HTTPS 请求没有解密内容，只能复现目标地址。</Text>
              </If>
            </View>
          )}
        </If>
        <If when={!model.current()}>
          <EmptyState symbol="→" title="选择一条请求查看详情" />
        </If>
      </Scroll>
    </View>
  );
}
