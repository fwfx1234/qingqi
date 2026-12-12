// 左侧集合面板：筛选、新建 / 导入 / 删除、按分组列接口。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { ApiModel } from "../model";

/** 方法徽标：只负责颜色，不参与业务。 */
function methodClass(method: string): Record<string, boolean> {
  return {
    "text-primary": method === "GET",
    "text-success": method === "POST",
    "text-destructive": method === "DELETE",
    "text-warning": method !== "GET" && method !== "POST" && method !== "DELETE",
  };
}

/** 集合面板。 */
export function CollectionPane(props: { model: ApiModel }) {
  const { workspace, curl, addRequest, removeRequest, select } = props.model;

  return (
    <View class="w-[24%] flex-col border-r border-border">
      <View class="px-3 py-3">
        <Input
          value={workspace.filter()}
          onChange={({ value }) => workspace.filter.set(value)}
          placeholder="筛选接口"
          class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1.5 text-[11px] text-foreground"
        />
        <View class="mt-2 flex-row items-center gap-3">
          <TextButton label="＋ 新建接口" onPress={addRequest} />
          <TextButton label="导入 cURL" tone="muted" onPress={() => void curl.openDialog()} />
          <TextButton label="删除" tone="muted" onPress={removeRequest} />
        </View>
      </View>

      <Scroll class="flex-1 px-2 pb-3">
        <Each of={workspace.grouped()} key={(group) => group.group}>
          {(group) => (
            <View class="mb-2">
              <Text class="mb-1 px-2 text-[11px] font-semibold text-ink-2">
                {group().group} {group().items.length}
              </Text>
              <Each of={group().items} key={(request) => request.id}>
                {(request) => (
                  <View
                    testID={`req-${request().id}`}
                    class="mb-0.5 flex-row items-center gap-2 rounded-(--radius-control) px-2 py-1.5"
                    classList={{
                      "bg-accent": workspace.selectedId() === request().id,
                      "bg-transparent": workspace.selectedId() !== request().id,
                    }}
                    onPress={() => select(request())}
                  >
                    <Text class="w-10 text-[9.5px] font-semibold" classList={methodClass(request().method)}>
                      {request().method}
                    </Text>
                    <Text class="flex-1 text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
                      {request().name}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          )}
        </Each>
      </Scroll>

      <View class="border-t border-border px-3 py-2">
        <Text class="text-[10px] text-ink-3">
          {workspace.requests().length} 个接口 · 环境 {workspace.vars().filter((v) => v.enabled).length} 个变量
        </Text>
      </View>
    </View>
  );
}
