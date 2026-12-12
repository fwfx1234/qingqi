// 队列表格：五列表头、逐行尺寸 / 节省 / 状态与底部空态提示。
import { Scroll, Text, View } from "nsh";
import { MiniHead } from "../../../src/ui/kit";
import type { ImageCompressModel } from "../model";
import { sizeLabel } from "../format";

/** 队列表格。 */
export function QueueTable(props: { model: ImageCompressModel }) {
  const { queue, settings } = props.model;

  return (
    <Scroll class="flex-1">
      <View class="px-3.5">
        <MiniHead
          cols={[
            { label: "文件" },
            { label: "原始", w: 92 },
            { label: "压缩后", w: 92 },
            { label: "节省", w: 72 },
            { label: "状态", w: 148 },
          ]}
        />
        <Each of={queue.items()} key={(item) => item.path}>
          {(item) => (
            <View
              class="flex-row items-center border-b border-border"
              classList={{ "bg-destructive/[0.08]": item().state === "failed" }}
            >
              <View class="flex-1 flex-row items-center gap-1 px-2 py-[7px]">
                <Text class="font-mono text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                  {item().name}
                </Text>
                <Text class="font-mono text-[11px] leading-[19px] text-ink-3">
                  {`· ${item().width}×${item().height}`}
                </Text>
              </View>
              <View class="w-[92px] px-2 py-[7px]">
                <Text class="font-mono text-[11px] leading-[19px] text-ink-2">{sizeLabel(item().original)}</Text>
              </View>
              <View class="w-[92px] px-2 py-[7px]">
                <Text
                  class="font-mono text-[11px] leading-[19px]"
                  classList={{
                    "text-success": item().state === "done",
                    "text-destructive": item().state === "failed",
                    "text-ink-3": item().state === "pending",
                  }}
                >
                  {item().state === "failed" ? "—" : sizeLabel(item().compressed)}
                </Text>
              </View>
              <View class="w-[72px] px-2 py-[7px]">
                <Text class="text-[11px] leading-[19px] text-ink-2">
                  {item().compressed
                    ? `${Math.round((1 - item().compressed / Math.max(1, item().original)) * 100)}%`
                    : "0%"}
                </Text>
              </View>
              <View class="w-[148px] px-2 py-[7px]">
                <Text
                  class="text-[11px] leading-[19px]"
                  classList={{
                    "text-success": item().state === "done",
                    "text-destructive": item().state === "failed",
                    "text-ink-3": item().state === "pending",
                  }}
                  style={{ numberOfLines: 1 }}
                >
                  {item().state === "done"
                    ? settings.autoSave()
                      ? "完成"
                      : "完成 · 临时"
                    : item().state === "failed"
                      ? `失败 · ${item().error}`
                      : "待压缩"}
                </Text>
              </View>
            </View>
          )}
        </Each>
        <Text class="py-2 text-[11px] leading-[16px] text-ink-3">
          空态：添加图片后显示队列 · JPEG 会压平 alpha · 格式/质量/alpha 自动保存
        </Text>
      </View>
    </Scroll>
  );
}
