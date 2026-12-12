// 主按钮：实心青瓷底（设计稿的「应用所选模式」「保留」）。
import { Text, View } from "nsh";

/** 实心主按钮；禁用时只变灰，不触发 onPress。 */
export function ConfirmButton(props: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <View
      class="rounded-(--radius-control) px-3 py-1.5"
      classList={{ "bg-primary": !props.disabled, "bg-muted": props.disabled ?? false }}
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
      accessibilityState={{ disabled: props.disabled ?? false }}
    >
      <Text
        class="text-[11px] font-medium"
        classList={{ "text-primary-foreground": !props.disabled, "text-ink-3": props.disabled ?? false }}
      >
        {props.label}
      </Text>
    </View>
  );
}
