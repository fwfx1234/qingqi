// 应用自己的样式化按钮：包 nsh/base 的 Button，页面不直接摆原生控件。
import { Text } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { control } from "./theme";

export function Button(props: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "ghost";
  disabled?: boolean;
}) {
  const variant = props.variant ?? "primary";
  return (
    <BaseButton
      onPress={props.onPress}
      disabled={props.disabled ?? false}
      class={variant === "primary" ? control.button : control.ghost}
    >
      <Text class={variant === "primary" ? "text-primary-foreground" : "text-foreground"}>
        {props.label}
      </Text>
    </BaseButton>
  );
}
