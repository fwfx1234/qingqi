// 顶部筛选行：分类标签 + 计数、搜索框、设置入口。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { historyCount } from "../../core/clipboard";
import { TextButton } from "../../ui/Controls";
import { FILTERS } from "./format";
import type { ClipboardModel } from "./model";

/** 筛选行（设计稿 08 顶部）。 */
export function FilterBar(props: { model: ClipboardModel }) {
  const model = props.model;
  return (
    <View class="flex-row items-center gap-3 border-b border-border px-4 py-2">
      <Each of={FILTERS} key={(item) => item.kind}>
        {(item) => (
          <Text
            class="whitespace-nowrap text-[11.5px]"
            classList={{
              "font-semibold text-foreground": model.filter() === item().kind,
              "text-ink-3": model.filter() !== item().kind,
            }}
            onPress={() => model.setFilter(item().kind)}
          >
            {item().label} {historyCount(item().kind)}
          </Text>
        )}
      </Each>
      <View class="flex-1" />
      <Input
        value={model.query()}
        onChange={({ value }) => model.setQuery(value)}
        placeholder="搜索历史内容"
        class="w-56 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11.5px] text-foreground"
      />
      <TextButton label="设置" tone="muted" onPress={() => model.settingsOpen.update((open) => !open)} />
    </View>
  );
}
