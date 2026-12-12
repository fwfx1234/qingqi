// 设计系统控件库（六）：布局与空态。
//
// 卡片 10 圆角、分组行（last 不描边）、空态卡（30 圆环 + 13 标题 + 11 说明）。
import { Text, View } from "nsh";
import type { JSX } from "nsh";

/** 内容卡片：白底、1px 描边、10 圆角。 */
export function Card(props: { children: JSX.Element; class?: string; pad?: boolean }) {
  return (
    <View class={"rounded-[10px] border border-border bg-card " + (props.pad === false ? "" : "p-4 ") + (props.class ?? "")}>
      {props.children}
    </View>
  );
}

/** 分组行：左标题 + 右控件，`last` 不描边。 */
export function Row(props: {
  label: string;
  hint?: string;
  children?: JSX.Element;
  last?: boolean;
  onPress?: () => void;
  class?: string;
}) {
  return (
    <View
      class={"flex-row items-center gap-3 py-3 " + (props.last ? "" : "border-b border-border ") + (props.class ?? "")}
      onPress={props.onPress}
    >
      <View class="flex-1 gap-[2px]">
        <Text class="text-[12px] leading-[17px] text-foreground" style={{ numberOfLines: 1 }}>
          {props.label}
        </Text>
        <If when={props.hint}>
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {props.hint ?? ""}
          </Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** 空态（`.state-card`）：30 圆环 + 13 标题 + 11 说明。 */
export function Empty(props: { title: string; hint?: string; glyph?: string; danger?: boolean; action?: JSX.Element }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-8">
      <View
        class="h-[30px] w-[30px] items-center justify-center rounded-full"
        classList={{ "bg-destructive/[0.08]": props.danger ?? false, "bg-secondary": !(props.danger ?? false) }}
      >
        <Text class="text-[13px] leading-[19px]" classList={{ "text-destructive": props.danger ?? false, "text-ink-3": !(props.danger ?? false) }}>
          {props.glyph ?? "○"}
        </Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-center text-[11px] leading-[16px] text-ink-2">{props.hint ?? ""}</Text>
      </If>
      {props.action}
    </View>
  );
}
