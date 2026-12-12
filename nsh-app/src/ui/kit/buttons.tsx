// 设计系统控件库（二）：按钮。
//
// 所有按钮单行不收缩（white-space:nowrap 等价于 shrink-0 + numberOfLines:1），
// 颜色只走语义 token（primary=青瓷、destructive=危险）。
import { Text, View } from "nsh";

/** 按钮：默认描边按钮（`.btn`）、主按钮（`.btn-pri`）、危险按钮（`.btn-dan`）。 */
export function Btn(props: {
  label: string;
  onPress?: () => void;
  tone?: "default" | "primary" | "danger";
  disabled?: boolean;
  testID?: string;
  /** 设计稿在工具栏里会把内边距压到 3px 9px，这里可覆盖。 */
  compact?: boolean;
  /** 标签前的符号（`▶` / `■` / `＋`），与标签同色同字号。 */
  glyph?: string;
}) {
  const tone = props.tone ?? "default";
  const pad = props.compact ? "px-[9px] py-[3px]" : "px-3 py-[5px]";
  return (
    <View
      class={"shrink-0 flex-row items-center justify-center gap-1 rounded-[6px] border " + pad}
      classList={{
        "border-input bg-card": tone === "default" && !props.disabled,
        "border-primary bg-primary": tone === "primary" && !props.disabled,
        "border-destructive bg-destructive": tone === "danger" && !props.disabled,
        "border-border bg-muted opacity-55": props.disabled ?? false,
      }}
      testID={props.testID}
      onPress={() => {
        if (!props.disabled) props.onPress?.();
      }}
    >
      <If when={props.glyph !== undefined}>
        <Text
          class="text-[11px] leading-[17px]"
          classList={{
            "text-foreground": tone === "default",
            "text-primary-foreground": tone === "primary",
            "text-white": tone === "danger",
          }}
        >
          {props.glyph ?? ""}
        </Text>
      </If>
      <Text
        class="text-[12px] leading-[17px]"
        classList={{
          "font-semibold text-foreground": tone === "default",
          "font-semibold text-primary-foreground": tone === "primary",
          "font-semibold text-white": tone === "danger",
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** 文字按钮（`.btn-txt`）：无边框，青瓷色，用于「清空 / 复制结果」这类次要动作。 */
export function BtnText(props: {
  label: string;
  onPress?: () => void;
  tone?: "primary" | "danger" | "muted";
  disabled?: boolean;
  testID?: string;
}) {
  const tone = props.tone ?? "primary";
  return (
    <View
      class="shrink-0 rounded-[6px] px-1.5 py-1"
      testID={props.testID}
      onPress={() => {
        if (!props.disabled) props.onPress?.();
      }}
    >
      <Text
        class="text-[11.5px] leading-[17px]"
        classList={{
          "text-primary": tone === "primary" && !props.disabled,
          "text-destructive": tone === "danger" && !props.disabled,
          "text-ink-2": tone === "muted" && !props.disabled,
          "text-ink-3 opacity-60": props.disabled ?? false,
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** 图标按钮：正方形，用于标题栏与行内动作。 */
export function IconBtn(props: { glyph: string; onPress?: () => void; active?: boolean; title?: string }) {
  return (
    <View
      class="h-6 w-6 shrink-0 items-center justify-center rounded-[5px]"
      classList={{ "bg-accent": props.active ?? false }}
      onPress={props.onPress}
    >
      <Text class="text-[12px]" classList={{ "text-primary": props.active ?? false, "text-ink-2": !(props.active ?? false) }}>
        {props.glyph}
      </Text>
    </View>
  );
}
