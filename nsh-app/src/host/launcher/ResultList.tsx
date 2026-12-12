// 启动器结果列表：虚拟列表 + 分页加载 + 空态 / footer。
//
// 滚动位置上抛给模型（view.start），方向键「越界才滚」依赖它；这里不自己判断选中项位置。
// 鼠标悬停只改高亮（model.highlight），绝不滚列表——滚动只由方向键和滚轮控制。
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
        // 高度固定：最后一页加载完时 hasMore 变 false，若此时把 footer 整个移除，
        // 列表内容会突然变短；正在底部的人会被 scroll view 夹回去，看起来像闪一下。
        <View class="h-[28px] shrink-0 items-center justify-center">
          <Text class="text-[10.5px] text-ink-3">
            {model.results().count === 0
              ? ""
              : model.hasMore()
                ? `继续滚动加载更多 · 共 ${model.results().count} 项`
                : `已加载全部 · 共 ${model.results().count} 项`}
          </Text>
        </View>
      )}
    >
      {(item, index) => (
        <ResultRow
          item={item()}
          selected={index() === model.selected()}
          testID={`launcher-row-${index()}`}
          onHover={() => model.highlight(index())}
          onActivate={() => void model.activate(item(), false)}
        />
      )}
    </List>
  );
}
