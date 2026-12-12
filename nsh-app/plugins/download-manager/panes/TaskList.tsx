// 任务列表：空态（区分「一条都没有」和「当前筛选没有」）+ 逐行渲染。
import { Scroll, View } from "nsh";
import { EmptyState } from "../../../src/ui/Controls";
import type { DownloadModel } from "../model";
import { TaskRow } from "./TaskRow";

/** 列表与空态。 */
export function TaskList(props: { model: DownloadModel }) {
  const downloads = props.model.downloads;
  return (
    <Scroll class="flex-1">
      <If when={downloads.visible().length === 0}>
        <View class="p-8">
          <EmptyState
            symbol="↓"
            title={downloads.rows().length === 0 ? "还没有下载任务" : `${downloads.filter()}里没有任务`}
            hint={downloads.rows().length === 0 ? "把链接粘到上面的输入框，按「开始下载」" : "换个筛选看看"}
          />
        </View>
      </If>
      <Each of={downloads.visible()} key={(t) => t.id}>
        {(t) => (
          <TaskRow
            task={t}
            onToggle={() => void downloads.toggleRow(t())}
            onRemove={() => void downloads.removeRow(t())}
            onOpenDir={() => void downloads.openDir()}
          />
        )}
      </Each>
    </Scroll>
  );
}
