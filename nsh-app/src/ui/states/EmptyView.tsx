// 空态卡：30 圆环 → 13 标题 → 11 副文案 → 最多一个主操作。
import { Text, View } from "nsh";
import type { JSX } from "nsh";

export function EmptyView(props: {
  title: string;
  hint?: string;
  action?: JSX.Element;
  symbol?: string;
  danger?: boolean;
}) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-10">
      <View
        class="h-[30px] w-[30px] items-center justify-center rounded-full"
        classList={{
          "bg-destructive/[0.08]": props.danger ?? false,
          "bg-secondary": !(props.danger ?? false),
        }}
      >
        <Text
          class="text-[13px] leading-[19px]"
          classList={{
            "text-destructive": props.danger ?? false,
            "text-ink-3": !(props.danger ?? false),
          }}
        >
          {props.symbol ?? "○"}
        </Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-center text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 2 }}>
          {props.hint ?? ""}
        </Text>
      </If>
      {props.action}
    </View>
  );
}
