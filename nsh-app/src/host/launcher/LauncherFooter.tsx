// 底部提示条：错误态只留一句说明，正常态给键盘模型，右侧是版本 / 载入状态。
import { Text, View } from "nsh";
import { executionFailure } from "../../core/failures";
import { frequencyReady } from "../../core/catalog";
import { APP_VERSION } from "../../core/version";

/** 底部状态条（36 高）。 */
export function LauncherFooter() {
  return (
    <View class="h-[36px] shrink-0 flex-row items-center gap-5 border-t border-border px-5">
      <If when={Boolean(executionFailure())}>
        <Text class="text-[10.5px] text-ink-3">错误就地展开，列表与其他条目保留</Text>
      </If>
      <If when={!executionFailure()}>
        <Text class="text-[10.5px] text-ink-3">↑↓ 选择</Text>
        <Text class="text-[10.5px] text-ink-3">↵ 打开</Text>
        <Text class="text-[10.5px] text-ink-3">⌥↵ 独立窗口</Text>
        <Text class="text-[10.5px] text-ink-3">⌘K 全部命令</Text>
      </If>
      <View class="flex-1" />
      <Text class="text-[10.5px] text-ink-3">
        {frequencyReady() ? `QingQi ${APP_VERSION}` : "正在载入目录…"}
      </Text>
    </View>
  );
}
