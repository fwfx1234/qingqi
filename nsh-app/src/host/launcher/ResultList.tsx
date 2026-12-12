// 启动器结果列表：虚拟列表 + 分页加载 + 空态 / footer。
//
// 滚动位置上抛给模型（view.start），方向键「越界才滚」依赖它；这里不自己判断选中项位置。
import { List, Text, View } from "nsh";
import { ROW_SIZE, type LauncherModel } from "./model";
import { ResultRow } from "./ResultRow";

/** 结果列表。 */
export function ResultList(props: { model: LauncherModel }) {
  const model = props.model;
  return (
    <List
      testID="launcher-results"
      class="max-h-[500px] flex-1"
      each={model.visible()}
      keyExtractor={(item) => item.id}
      estimatedItemSize={ROW_SIZE}
      contentClass="gap-1 px-2.5 py-2.5"
      ref={(node) => model.attachList(node)}
      smoothWheel
      onScrollEnd={() => model.syncScrollFromList()}
      onLoadMore={model.loadMore}
      loadMoreThreshold={0.6}
      empty={() => (
        <View class="items-center gap-2 py-16">
          <Text class="text-[15px] font-medium text-foreground">没有匹配结果</Text>
          <Text class="text-[12px] text-ink-3">换一个关键词，或回车联网搜索</Text>
        </View>
      )}
      footer={() => (
        <If when={model.hasMore()}>
          <View class="items-center py-1.5">
            <Text class="text-[10.5px] text-ink-3">继续滚动加载更多 · 共 {model.results().count} 项</Text>
          </View>
        </If>
      )}
    >
      {(item, index) => (
        <ResultRow
          item={item()}
          selected={index() === model.selected()}
          onSelect={() => model.selected.set(index())}
          onActivate={() => void model.activate(item(), false)}
        />
      )}
    </List>
  );
}
