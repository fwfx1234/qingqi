// 一条下载任务：标题 / 速度 / 进度条 / 百分比 / 行内动作。
// 接收 Each 的访问器而不是任务快照，因此进度变化时这一行会跟着刷新。
import { Text, View } from "nsh";
import type { DownloadTask } from "../../../src/sdk/types";
import { actionLabel, hostOf, percent, sizeLine, speedLine } from "../format";

/** 单条任务行。 */
export function TaskRow(props: {
  task: () => DownloadTask;
  onToggle: () => void;
  onRemove: () => void;
  onOpenDir: () => void;
}) {
  const task = props.task;
  return (
    <View
      testID={`task-${task().id}`}
      class="border-b border-border px-4 py-2.5"
      classList={{ "bg-[#FBEAE8]": task().status === "failed", "bg-transparent": task().status !== "failed" }}
    >
      <View class="flex-row items-center gap-2">
        <Text class="flex-1 text-[11.5px] font-medium text-foreground" style={{ numberOfLines: 1 }}>
          {task().name}
        </Text>
        <Text
          class="text-[10px]"
          classList={{
            "text-destructive": task().status === "failed",
            "text-ink-2": task().status !== "failed",
          }}
          style={{ numberOfLines: 1 }}
        >
          {speedLine(task())}
        </Text>
        <If when={task().status === "queued"}>
          <Text class="text-[10px] text-primary" onPress={props.onToggle}>
            置顶队列
          </Text>
        </If>
      </View>

      <Text class="mt-0.5 text-[10px] text-ink-3" style={{ numberOfLines: 1 }}>
        {hostOf(task())}  ·  {sizeLine(task())}
      </Text>

      <View class="mt-1.5 flex-row items-center gap-2">
        <View class="h-[3px] flex-1 overflow-hidden rounded-full bg-muted">
          <View
            class="h-full rounded-full"
            classList={{ "bg-destructive": task().status === "failed", "bg-primary": task().status !== "failed" }}
            style={{ width: `${Math.max(1, percent(task()))}%` }}
          />
        </View>
        <Text class="w-8 text-right text-[10px] text-ink-3">{percent(task())}%</Text>
        <View class="flex-row items-center gap-2">
          <Text class="text-[10px] text-primary" onPress={props.onToggle}>
            {actionLabel(task())}
          </Text>
          <If when={task().status === "done"}>
            <Text class="text-[10px] text-ink-3" onPress={props.onOpenDir}>
              打开
            </Text>
          </If>
          <If when={task().status === "failed"}>
            <Text class="text-[10px] text-primary" onPress={props.onToggle}>
              重试
            </Text>
          </If>
          <Text class="text-[10px] text-ink-3" onPress={props.onRemove}>
            删除
          </Text>
        </View>
      </View>
    </View>
  );
}
