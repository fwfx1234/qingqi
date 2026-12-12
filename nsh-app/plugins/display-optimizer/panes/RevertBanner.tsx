// 底部自动恢复横幅：只有切换后有未确认的回滚倒计时才出现。
import { Text, View } from "nsh";
import { TextButton } from "../../../src/ui/Controls";
import { ConfirmButton } from "./ConfirmButton";
import type { DisplayModel } from "../use-display";

/** 回滚横幅（设计稿 17 底部）。 */
export function RevertBanner(props: { model: DisplayModel }) {
  const model = props.model;
  return (
    <If when={model.revertIn() !== null}>
      <View class="flex-row items-center gap-3 border-t border-border bg-accent px-4 py-2.5">
        <View class="h-1.5 w-1.5 rounded-full bg-primary" />
        <Text class="flex-1 text-[11px] text-foreground">
          显示模式已切换，{model.revertIn()} 秒后未确认将自动恢复
        </Text>
        <ConfirmButton label="保留" onPress={model.confirm} />
        <TextButton label="立即恢复" tone="muted" onPress={model.restoreNow} />
      </View>
    </If>
  );
}
