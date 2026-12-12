// 请求表：表头 + 列表/树状两种排布 + 底部统计。
import { Scroll, Text, View } from "nsh";
import { EmptyState } from "../../../src/ui/Controls";
import { RequestRow } from "./RequestRow";
import type { CaptureModel } from "../model";

/** 请求表（左侧主区）。 */
export function RequestTable(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <View class="flex-1 flex-col">
      <View class="flex-row border-b border-border bg-secondary px-3 py-1.5">
        <Text class="w-14 text-[10px] text-ink-3">方法</Text>
        <If when={model.layout() === "list"}>
          <Text class="w-36 text-[10px] text-ink-3">域名</Text>
        </If>
        <Text class="flex-1 text-[10px] text-ink-3">路径</Text>
        <Text class="w-12 text-right text-[10px] text-ink-3">状态</Text>
        <Text class="w-16 text-right text-[10px] text-ink-3">大小</Text>
        <Text class="w-14 text-right text-[10px] text-ink-3">耗时</Text>
      </View>

      <Scroll class="flex-1">
        <If when={model.visible().length === 0}>
          <EmptyState
            symbol="◎"
            title={model.entries().length ? "当前过滤没有匹配" : "还没有捕获到请求"}
            hint={`点「启动代理」，然后把应用或系统代理指向 127.0.0.1:${model.port()}；明文 HTTP 会显示在这里`}
          />
        </If>

        {/* 列表：按抓包顺序平铺（设计稿 s06 原形态）。 */}
        <If when={model.layout() === "list"}>
          <Each of={model.visible().slice(0, 300)} key={(entry) => entry.id}>
            {(entry) => (
              <RequestRow
                entry={entry()}
                showHost
                active={model.current()?.id === entry().id}
                onSelect={() => model.selectedId.set(entry().id)}
              />
            )}
          </Each>
        </If>

        {/* 树状：按域名聚合，组头可折叠（设计稿 s24）。 */}
        <If when={model.layout() === "tree"}>
          <Each of={model.groups()} key={(group) => group.host}>
            {(group) => (
              <View>
                <View
                  testID={`capture-group-${group().host}`}
                  class="flex-row items-center gap-1.5 border-b border-border bg-secondary/70 px-3 py-1.5"
                  onPress={() => model.toggleGroup(group().host)}
                >
                  <Text class="text-[10px] text-ink-3">{model.isCollapsed(group().host) ? "›" : "⌄"}</Text>
                  <Text class="text-[11px] font-semibold text-foreground">{group().host}</Text>
                  <Text class="text-[10px] text-ink-3">{group().items.length}</Text>
                  <View class="flex-1" />
                  <If when={model.isCollapsed(group().host)}>
                    <Text class="text-[10px] text-ink-3">已折叠 · 点击展开</Text>
                  </If>
                </View>
                <If when={!model.isCollapsed(group().host)}>
                  <Each of={group().items.slice(0, 300)} key={(entry) => entry.id}>
                    {(entry) => (
                      <RequestRow
                        entry={entry()}
                        showHost={false}
                        active={model.current()?.id === entry().id}
                        onSelect={() => model.selectedId.set(entry().id)}
                      />
                    )}
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </If>
      </Scroll>

      <View class="flex-row items-center border-t border-border px-3 py-2">
        <Text class="text-[10px] text-ink-3">
          {model.layout() === "tree"
            ? `${model.groups().length} 个域名 · ${model.visible().length} 条请求`
            : `${model.visible().length} / ${model.entries().length} 条`}{" "}
          · 最多保留 1000 条
        </Text>
        <View class="flex-1" />
        <Text class="text-[10px] text-ink-3">
          {model.proxyError() ? model.proxyError() : model.layout() === "tree" ? "按域名聚合" : "按抓包顺序"}
        </Text>
      </View>
    </View>
  );
}
