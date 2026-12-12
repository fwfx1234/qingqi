// 执行错误条（设计稿 19）：保留列表，在下方就地展开原因与三个动作。
import { Text, View } from "nsh";
import { executionFailure } from "../../core/failures";
import type { LauncherModel } from "./model";

/** 错误条：主体 + 重试 / 复制详情 / 打开日志。 */
export function ExecutionErrorBar(props: { model: LauncherModel }) {
  const model = props.model;
  return (
    <View
      testID="execution-error"
      class="mx-2.5 mb-2 shrink-0 gap-1 rounded-(--radius-card) border-l-2 border-destructive bg-destructive/[0.08] px-3 py-2"
    >
      <Text class="text-[12px] leading-[17px] font-semibold text-destructive">
        {executionFailure()?.subject ?? ""} 执行失败
      </Text>
      <Text class="text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 2 }}>
        {executionFailure()?.reason ?? ""}
      </Text>
      <Text class="text-[10.5px] leading-[15px] text-ink-3">详情已写入日志</Text>
      {/* 设计稿 19：三个动作属于错误条本身，不是状态栏；状态栏只留说明。 */}
      <View class="mt-1 flex-row items-center gap-4">
        <Text testID="error-retry" class="text-[10.5px] text-primary" onPress={() => executionFailure()?.retry()}>
          ↵ 重试
        </Text>
        <Text testID="error-copy" class="text-[10.5px] text-ink-3" onPress={() => model.runAction("copyError")}>
          ⇧⌘C 复制详情
        </Text>
        <Text testID="error-logs" class="text-[10.5px] text-ink-3" onPress={() => model.runAction("openLogs")}>
          ⌘O 打开日志
        </Text>
      </View>
    </View>
  );
}
