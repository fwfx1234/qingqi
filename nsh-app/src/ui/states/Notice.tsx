// 执行结果 / 状态提示：一行文字，底部或顶部常驻。
import { Text } from "nsh";

export function Notice(props: { text: string; tone?: "primary" | "danger" | "muted" }) {
  return (
    <If when={Boolean(props.text)}>
      <Text
        class="text-[11px] leading-[16px]"
        classList={{
          "text-primary": (props.tone ?? "primary") === "primary",
          "text-destructive": props.tone === "danger",
          "text-ink-3": props.tone === "muted",
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.text}
      </Text>
    </If>
  );
}
