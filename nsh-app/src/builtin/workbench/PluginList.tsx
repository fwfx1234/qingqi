// 左侧清单（42%）：每个插件的名称、来源徽章、id 与类型。
import { Scroll, Text, View } from "nsh";
import { rows, type WorkbenchModel } from "./model";

/** 插件清单列表。 */
export function PluginList(props: { model: WorkbenchModel }) {
  const model = props.model;
  return (
    <View class="w-[42%] flex-col border-r border-border">
      <Scroll class="flex-1 px-3 py-3">
        <Each of={rows()} key={(row) => row.id}>
          {(row) => (
            <View
              class="mb-1.5 rounded-(--radius-card) border px-3 py-2.5"
              classList={{
                "border-input bg-card": model.selectedId() === row().id,
                "border-transparent bg-transparent": model.selectedId() !== row().id,
              }}
              onPress={() => model.selectedId.set(row().id)}
            >
              <View class="flex-row items-center gap-2">
                <Text class="flex-1 text-[12.5px] font-medium text-foreground">{row().name}</Text>
                <Text class="rounded bg-muted px-1.5 py-0.5 text-[10px] text-ink-3">{row().source}</Text>
              </View>
              <Text class="mt-1 text-[10.5px] text-ink-3">{row().id} · {row().kind}</Text>
            </View>
          )}
        </Each>
      </Scroll>
    </View>
  );
}
