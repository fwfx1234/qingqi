// 设计系统控件库（四）：标牌与状态。
//
// 标牌、进度条、警告/危险条、状态栏、键位提示；颜色只走语义 token。
import { Text, View } from "nsh";
import type { JSX } from "nsh";

/** 小标牌（`.pill`）：默认中性，acc 青瓷底，dan 危险，ok 成功。 */
export function Pill(props: {
  text: string;
  tone?: "default" | "acc" | "dan" | "ok";
  mono?: boolean;
  onPress?: () => void;
}) {
  const tone = props.tone ?? "default";
  return (
    <View
      class="shrink-0 self-start rounded-[4px] px-1.5 py-[2px]"
      classList={{
        "bg-secondary": tone === "default",
        "bg-accent": tone === "acc",
        "bg-destructive/[0.08]": tone === "dan",
        "bg-success/10": tone === "ok",
      }}
      onPress={props.onPress}
    >
      <Text
        class={"text-[11px] leading-[16px] " + (props.mono ? "font-mono " : "")}
        classList={{
          "text-ink-2": tone === "default",
          "text-primary": tone === "acc",
          "text-destructive": tone === "dan",
          "text-success": tone === "ok",
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.text}
      </Text>
    </View>
  );
}

/** 进度条（`.progress`）：4 高轨道 + 青瓷填充。 */
export function Progress(props: { value: number; class?: string }) {
  const pct = Math.max(0, Math.min(1, props.value));
  return (
    <View class={"mt-1.5 h-1 shrink-0 overflow-hidden rounded-[3px] bg-border " + (props.class ?? "")}>
      <View class="h-1 rounded-[3px] bg-primary" style={{ width: `${Math.round(pct * 100)}%` }} />
    </View>
  );
}

/** 警告条（`.warnbar`）。 */
export function WarnBar(props: { text: string; class?: string }) {
  return (
    <View class={"shrink-0 rounded-[6px] border border-warning/[0.35] bg-warning/10 px-3 py-2 " + (props.class ?? "")}>
      <Text class="text-[12px] leading-[17px] text-ink-2">{props.text}</Text>
    </View>
  );
}

/** 危险条（`.dangerbar`）：左侧 2px 实线。 */
export function DangerBar(props: { text: string; class?: string }) {
  return (
    <View class={"shrink-0 rounded-[6px] border-l-2 border-destructive bg-destructive/[0.08] px-3 py-2 " + (props.class ?? "")}>
      <Text class="text-[12px] leading-[17px] text-ink-2">{props.text}</Text>
    </View>
  );
}

/** 状态栏（插件窗口 26 高，设计 `.statusbar`）：左信息 + 右侧快捷键提示。 */
export function StatusBar(props: { left?: string; right?: JSX.Element | string; testID?: string }) {
  return (
    <View
      class="h-[26px] shrink-0 flex-row items-center gap-3 border-t border-border bg-secondary px-3.5"
      testID={props.testID}
    >
      <If when={props.left}>
        <View class="flex-row items-center gap-1.5">
          <View class="h-[5px] w-[5px] rounded-full bg-primary" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {props.left ?? ""}
          </Text>
        </View>
      </If>
      <View class="flex-1" />
      <If when={props.right}>
        {typeof props.right === "string" ? (
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {props.right as string}
          </Text>
        ) : (
          props.right
        )}
      </If>
    </View>
  );
}

/** 键位提示（`kbd`）：等宽 11px，双边框。 */
export function Kbd(props: { keys: string }) {
  return (
    <View class="shrink-0 rounded-[4px] border border-input bg-card px-1.5 py-[1px]">
      <Text class="font-mono text-[11px] leading-[16px] text-ink-2">{props.keys}</Text>
    </View>
  );
}
