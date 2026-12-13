// 左侧历史列表（34%）：虚拟列表 + 分页 + 空态 / footer。
import { List, Text, View } from "nsh";
import { clipReady } from "../../core/clipboard";
import { EmptyState } from "../../ui/Controls";
import { clipHint, kindLabel, timeLabel } from "./format";
import type { ClipboardModel } from "./model";

/** 历史列表。 */
export function HistoryList(props: { model: ClipboardModel }) {
  const model = props.model;
  return (
    <View class="w-[34%] flex-col border-r border-border">
      {/* 虚拟列表：只挂载视口附近的回收单元格，滚动到底自动追加下一页。 */}
      <List
        testID="clipboard-history-list"
        class="flex-1"
        each={model.visible()}
        keyExtractor={(record) => String(record.id)}
        estimatedItemSize={50}
        contentClass="px-2 py-2"
        ref={(node) => model.attachList(node)}
        onScrollEnd={() => model.syncScrollFromList()}
        onLoadMore={model.loadMore}
        loadMoreThreshold={0.6}
        empty={() => (
          <EmptyState
            symbol="📋"
            title={clipReady() ? "还没有剪贴板记录" : "正在加载历史…"}
            hint="复制任意文本、图片或文件，历史会自动出现"
          />
        )}
        footer={() => (
          <View class="items-center py-2">
            <Text class="text-[10.5px] text-ink-3">
              {model.hasMore() ? "继续滚动加载更多" : `已加载全部 ${model.visible().length} 条`}
            </Text>
          </View>
        )}
      >
        {(record, i) => (
          <View
            testID={`clipboard-history-row-${i()}`}
            class="mb-1 flex-row items-stretch overflow-hidden rounded-(--radius-control)"
            classList={{
              "bg-card shadow-sm": i() === model.index(),
              "bg-transparent": i() !== model.index(),
            }}
            onPress={(event) => {
              // 单击只选中；双击（或双触）直接复制这一条并关窗，与回车一致。
              model.tapRow(i(), record());
              if (event.clickCount >= 2) void model.copyRecord(record());
            }}
          >
            <View class="flex w-[5px] shrink-0 items-center justify-center">
              <View
                class="h-[22px] w-[2px] rounded-full transition-colors"
                classList={{
                  "bg-primary": i() === model.index(),
                  "bg-transparent": i() !== model.index(),
                }}
              />
            </View>
            <View class="flex-1 py-1.5 pl-1 pr-2.5">
              <Text class="text-[11.5px] leading-4 text-foreground" style={{ numberOfLines: 1 }}>
                {clipHint(record())}
              </Text>
              <View class="mt-0.5 flex-row items-center gap-1.5">
                <Text class="text-[10px] text-ink-3">
                  {kindLabel(record().kind)} · {timeLabel(record().at)}
                </Text>
                <If when={record().pinned}>
                  <Text class="text-[10px] text-primary">· 已置顶</Text>
                </If>
              </View>
            </View>
          </View>
        )}
      </List>
    </View>
  );
}
