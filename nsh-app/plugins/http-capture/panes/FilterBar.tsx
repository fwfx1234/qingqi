// 第二行：分类筛选（带实时计数）+ 树状/列表切换 + Host 过滤。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import { FILTERS } from "../format";
import type { CaptureModel } from "../model";

/** 筛选行。 */
export function FilterBar(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
      <Each of={FILTERS} key={(f) => f.id}>
        {(f) => (
          <Text
            class="text-[11px]"
            classList={{
              "font-semibold text-primary": model.filter() === f().id,
              "text-ink-2": model.filter() !== f().id,
            }}
            onPress={() => model.filter.set(f().id)}
          >
            {f().label} {model.countOf(f().id)}
          </Text>
        )}
      </Each>
      <View class="flex-1" />
      {/* 树状 / 列表切换（设计稿 s24） */}
      <Each of={[["tree", "树状"], ["list", "列表"]] as ["tree" | "list", string][]} key={(pair) => pair[0]}>
        {(pair) => (
          <Text
            testID={`layout-${pair()[0]}`}
            class="text-[10px]"
            classList={{
              "font-semibold text-primary": model.layout() === pair()[0],
              "text-ink-3": model.layout() !== pair()[0],
            }}
            onPress={() => model.setLayout(pair()[0])}
          >
            {pair()[1]}
          </Text>
        )}
      </Each>
      <Input
        value={model.hostFilter()}
        onChange={({ value }) => model.hostFilter.set(value)}
        placeholder="Host 过滤"
        class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
      />
      <TextButton label="清空过滤" tone="muted" onPress={() => model.hostFilter.set("")} />
    </View>
  );
}
