// 右侧预览（66%）：类型徽章 + 置顶/删除，图片或正文，文件列表与元信息。
import { Image, Scroll, Text, View } from "nsh";
import { EmptyState, TextButton } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";
import { ICON_FOR, kindLabel, timeLabel } from "./format";
import type { ClipboardModel } from "./model";

/** 预览面板。 */
export function PreviewPane(props: { model: ClipboardModel }) {
  const model = props.model;
  return (
    <View class="flex-1 flex-col px-4 py-3">
      <If when={model.selected()}>
        {(record) => (
          <>
            <View class="flex-row items-center gap-2">
              <View class="flex-row items-center gap-1.5 rounded-(--radius-control) bg-accent px-2 py-1">
                <Icon name={ICON_FOR[record().kind]} size={12} />
                <Text class="text-[10.5px] text-accent-foreground">{kindLabel(record().kind)}</Text>
              </View>
              <View class="flex-1" />
              <TextButton label={record().pinned ? "取消置顶" : "置顶"} tone="muted" onPress={model.togglePin} />
              <TextButton label="删除" tone="danger" onPress={model.remove} />
            </View>

            <Scroll class="mt-3 flex-1">
              <If when={Boolean(record().imagePath)}>
                <View class="items-center rounded-(--radius-card) border border-border bg-card p-4">
                  <Image src={`file://${record().imagePath}`} style={{ width: 360, height: 220 }} />
                </View>
              </If>
              <If when={!record().imagePath}>
                <View class="rounded-(--radius-card) border border-border bg-card p-4">
                  <Text class="text-[13px] leading-6 text-foreground">{record().content}</Text>
                </View>
              </If>
              <If when={record().files && record().files!.length > 0}>
                <View class="mt-2 gap-1 rounded-(--radius-card) border border-border bg-card p-3">
                  <Each of={record().files ?? []} key={(path) => path}>
                    {(path) => <Text class="text-[11px] text-primary">{path()}</Text>}
                  </Each>
                </View>
              </If>
              <Text class="mt-2 text-[10.5px] text-ink-3">
                {record().kind === "image" ? "图片" : `${record().content.length} 字`} · 来源 {record().source} ·{" "}
                {timeLabel(record().at)}
              </Text>
            </Scroll>
          </>
        )}
      </If>
      <If when={!model.selected()}>
        <EmptyState symbol="→" title="选择左侧记录查看详情" />
      </If>
    </View>
  );
}
