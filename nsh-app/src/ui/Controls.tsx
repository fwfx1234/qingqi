// 共享控件兼容层：保留旧调用名，样式与度量全部来自 kit/（对齐 03-ui-design.html）。
// 这里只做 prop 名适配，不再重复实现任何样式，避免两处控件库各自漂移。
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import {
  BtnText as KitBtnText,
  Card as KitCard,
  Empty as KitEmpty,
  Row as KitRow,
  Segmented as KitSegmented,
  StatusBar as KitStatusBar,
} from "./kit";

export { Switch as Toggle, Btn, BtnText, Pill, Progress, NumberField } from "./kit";

/** 左侧文字、右侧控件的设置行。 */
export function SettingRow(props: {
  label: string;
  hint?: string;
  children?: JSX.Element;
  last?: boolean;
}) {
  return <KitRow {...props} />;
}

/** 分类小节标题（Kit 无对应控件，保留于此）。 */
export function SectionTitle(props: { title: string; hint?: string; right?: JSX.Element }) {
  return (
    <View class="flex-row items-end gap-2 pb-1 pt-2">
      <View class="flex-1 gap-[2px]">
        <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
        <If when={props.hint}>
          <Text class="text-[11px] leading-[16px] text-ink-3">{props.hint}</Text>
        </If>
      </View>
      {props.right}
    </View>
  );
}

/** 分段选择（主题、格式等）。 */
export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string; count?: number; testID?: string }[];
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
  return <KitBtnText {...props} />;
}

/** 空状态：图标或符号 + 一句主文案 + 一句说明。 */
export function EmptyState(props: { symbol?: string; title: string; hint?: string; children?: JSX.Element }) {
  return <KitEmpty glyph={props.symbol} title={props.title} hint={props.hint} action={props.children} />;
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

/** 页面内的分区面板（无内边距，由调用方决定内容留白）。 */
export function Panel(props: { children: JSX.Element; class?: string }) {
  return (
    <KitCard pad={false} class={props.class}>
      {props.children}
    </KitCard>
  );
}
