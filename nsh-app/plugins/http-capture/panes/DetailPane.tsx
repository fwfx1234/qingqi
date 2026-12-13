// 右侧详情（36%）：请求 / 响应 / Headers / 构造 四个页签 + 复制 cURL + 备注。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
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
              <View class="flex-row items-center gap-2">
                <Text class="w-14 shrink-0 text-[10px] text-ink-3">备注</Text>
                <Input
                  testID="capture-note"
                  value={entry().note}
                  onChange={({ value }) => void model.setNote(value)}
                  placeholder="给这条请求加备注"
                  class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[10px] text-foreground"
                />
              </View>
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
                <Text class="text-[10px] text-ink-3">复现命令（可编辑后直接发送）</Text>
                <View class="flex-row items-center gap-2">
                  <Input
                    testID="send-method"
                    value={model.draftMethod()}
                    onChange={({ value }) => model.draftMethod.set(value.toUpperCase())}
                    class="w-20 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center font-mono text-[10px] text-foreground"
                  />
                  <Input
                    testID="send-url"
                    value={model.draftUrl()}
                    onChange={({ value }) => model.draftUrl.set(value)}
                    placeholder="https://example.com/path"
                    class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] text-foreground"
                  />
                </View>
                <Text class="text-[10px] text-ink-3">请求体</Text>
                <Input
                  testID="send-body"
                  value={model.draftBody()}
                  onChange={({ value }) => model.draftBody.set(value)}
                  multiline
                  placeholder="可选"
                  class="h-[80px] rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] leading-4 text-foreground"
                />
                <View class="flex-row items-center gap-2">
                  <TextButton label="发送" onPress={() => void model.send()} />
                  <Text class="text-[10px] text-ink-2">{model.sendState()}</Text>
                </View>
                <Text class="text-[10px] leading-4 text-ink-3">
                  发送走宿主 HTTP 客户端，不经过本机代理，也不会被自己抓到。
                </Text>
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
