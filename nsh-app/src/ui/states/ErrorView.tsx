// 错误态：一行原因 + 重试。
import { Text, View } from "nsh";

export function ErrorView(props: { reason: string; onRetry?: () => void }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-10">
      <View class="h-[30px] w-[30px] items-center justify-center rounded-full bg-destructive/[0.08]">
        <Text class="text-[13px] leading-[19px] text-destructive">!</Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">加载失败</Text>
      <Text class="text-center text-[11px] leading-[16px] text-ink-2">{props.reason}</Text>
      <If when={props.onRetry}>
        <Text class="pt-1 text-[11px] leading-[16px] text-primary" onPress={() => props.onRetry?.()}>
          重试
        </Text>
      </If>
    </View>
  );
}
