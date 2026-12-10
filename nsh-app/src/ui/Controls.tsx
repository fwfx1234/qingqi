// 共享控件（兼容层）：设置行、小节标题、分段选择、文本按钮、空状态与状态栏。
// 度量统一来自 Kit.tsx（对齐 03-ui-design.html），这里只保留旧调用名，避免各页面重复手写。
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Segmented as KitSegmented, StatusBar as KitStatusBar } from "./Kit";

export { Switch as Toggle, Btn, BtnText, Pill, Progress } from "./Kit";

/** 左侧文字、右侧控件的设置行。 */
export function SettingRow(props: {
  label: string;
  hint?: string;
  children?: JSX.Element;
  /** 最后一行不画分隔线。 */
  last?: boolean;
}) {
  return (
    <View class={"flex-row items-center gap-3 py-3 " + (props.last ? "" : "border-b border-border")}>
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

/** 分类小节标题。 */
export function SectionTitle(props: { title: string; hint?: string; right?: JSX.Element }) {
  return (
    <View class="flex-row items-end gap-2 pb-1 pt-2">
      <View class="flex-1 gap-[2px]">
        <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
        <If when={props.hint}>
          <Text class="text-[11px] leading-[16px] text-ink-3">{props.hint ?? ""}</Text>
        </If>
      </View>
      {props.right}
    </View>
  );
}

/** 分段选择（主题、格式等）。 */
export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  class?: string;
}) {
  return <KitSegmented value={props.value} options={props.options} onChange={props.onChange} class={props.class} />;
}

/** 文本按钮，按语义色区分主次。 */
export function TextButton(props: {
  label: string;
  onPress: () => void;
  tone?: "primary" | "muted" | "danger";
  disabled?: boolean;
}) {
  return (
    <View
      class="shrink-0 rounded-[6px] px-1.5 py-1"
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
    >
      <Text
        class="text-[11.5px] leading-[17px]"
        classList={{
          "text-primary": (props.tone ?? "primary") === "primary" && !props.disabled,
          "text-ink-2": props.tone === "muted" && !props.disabled,
          "text-destructive": props.tone === "danger" && !props.disabled,
          "text-ink-3 opacity-60": props.disabled ?? false,
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** 空状态：图标或符号 + 一句主文案 + 一句说明。 */
export function EmptyState(props: { symbol?: string; title: string; hint?: string; children?: JSX.Element }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-10">
      <View class="h-[30px] w-[30px] items-center justify-center rounded-full bg-secondary">
        <Text class="text-[13px] leading-[19px] text-ink-3">{props.symbol ?? "○"}</Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-center text-[11px] leading-[16px] text-ink-2">{props.hint}</Text>
      </If>
      {props.children}
    </View>
  );
}

/** 底部状态栏：左、中、右三栏（26 高）。`left` 只接受纯文本，直接交给 Kit 渲染。 */
export function StatusBar(props: {
  left?: string;
  center?: JSX.Element | string;
  right?: JSX.Element | string;
}) {
  const part = (value: JSX.Element | string | undefined) =>
    typeof value === "string" ? (
      <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
        {value}
      </Text>
    ) : (
      value
    );
  return (
    <KitStatusBar
      left={props.left}
      right={
        <View class="flex-row items-center gap-3">
          {props.center}
          {part(props.right)}
        </View>
      }
    />
  );
}

/** 页面内的分区面板。 */
export function Panel(props: { children: JSX.Element; class?: string }) {
  return (
    <View class={"rounded-[10px] border border-border bg-card " + (props.class ?? "")}>{props.children}</View>
  );
}
