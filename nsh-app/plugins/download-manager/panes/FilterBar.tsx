// 筛选行：四态筛选（带实时计数）+ 全部暂停 / 清空已完成。
import { Text, View } from "nsh";
import { TextButton } from "../../../src/ui/Controls";
import { FILTERS } from "../format";
import type { DownloadModel } from "../model";

/** 筛选与批量操作行。 */
export function FilterBar(props: { model: DownloadModel }) {
  const downloads = props.model.downloads;
  return (
    <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
      <Each of={FILTERS} key={(f) => f}>
        {(f) => (
          <Text
            testID={`filter-${f()}`}
            class="text-[11px]"
            classList={{
              "font-semibold text-primary": downloads.filter() === f(),
              "text-ink-2": downloads.filter() !== f(),
            }}
            onPress={() => downloads.filter.set(f())}
          >
            {f()} {downloads.counts()[f()]}
          </Text>
        )}
      </Each>
      <View class="flex-1" />
      <TextButton label="全部暂停" tone="muted" onPress={() => void downloads.pauseAll()} />
      <TextButton label="清空已完成" tone="muted" onPress={() => void downloads.clearDone()} />
    </View>
  );
}
