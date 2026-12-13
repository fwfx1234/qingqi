// 设计系统控件库（三）：输入与选择。
//
// 输入框 32 高、描边 `input`、6 圆角；开关 30×17；分段选择用 rail + 卡片高亮；
// 标签页 36 高、选中项底部 2px 青瓷线。
import { Text, View, effect, signal } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

/** 输入框：32 高、描边 `input`、6 圆角（`.field`）。 */
export function Field(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  flex?: boolean;
  autoFocus?: boolean;
  onSubmit?: () => void;
  class?: string;
  testID?: string;
  password?: boolean;
}) {
  return (
    <Input
      value={props.value}
      onChange={(e: { value: string }) => props.onChange(e.value)}
      onKeyDown={(e: { key: string }) => {
        if (e.key === "Enter") props.onSubmit?.();
      }}
      placeholder={props.placeholder ?? ""}
      autoFocus={props.autoFocus ?? false}
      masked={props.password ?? false}
      class={
        "h-8 shrink-0 rounded-[6px] border border-input bg-card px-2.5 text-[12px] text-foreground placeholder:text-ink-3 " +
        (props.mono ? "font-mono " : "") +
        (props.flex ? "flex-1 " : "") +
        (props.class ?? "")
      }
      testID={props.testID}
    />
  );
}

/** 开关：30×17 轨道 + 13 滑块（设计 `.switch`）。 */
export function Switch(props: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <View
      class="h-[17px] w-[30px] shrink-0 rounded-full p-[2px]"
      classList={{
        "bg-primary": props.checked && !props.disabled,
        "bg-input": !props.checked && !props.disabled,
        "bg-border opacity-60": props.disabled ?? false,
      }}
      onPress={() => {
        if (!props.disabled) props.onChange(!props.checked);
      }}
      accessibilityLabel={props.label}
    >
      <View
        class="h-[13px] w-[13px] rounded-full bg-white shadow-sm"
        style={{ marginLeft: props.checked ? 13 : 0 }}
      />
    </View>
  );
}

/** 分段选择（`.segmented`）：底色 rail，选中卡片高亮。 */
export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string; count?: number; testID?: string }[];
  onChange: (value: T) => void;
  class?: string;
}) {
  return (
    <View class={"shrink-0 flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px] " + (props.class ?? "")}>
      <Each of={props.options} key={(o) => o.value}>
        {(o) => (
          <View
            testID={o().testID}
            class="shrink-0 flex-row items-center rounded-[4px] px-2.5 py-1"
            classList={{ "bg-card shadow-sm": props.value === o().value }}
            onPress={() => props.onChange(o().value)}
          >
            <Text
              class="text-[11px] leading-[16px]"
              classList={{
                "text-foreground": props.value === o().value,
                "text-ink-2": props.value !== o().value,
              }}
              style={{ numberOfLines: 1 }}
            >
              {o().label}
            </Text>
            <If when={o().count !== undefined}>
              <Text class="ml-1 text-[10px] leading-[16px] text-ink-3">{String(o().count ?? "")}</Text>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

/** 标签页：36 高，选中项底部 2px 青瓷线（`.tabs`）。 */
export function Tabs<T extends string>(props: {
  value: T;
  items: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  right?: JSX.Element;
}) {
  return (
    <View class="h-9 shrink-0 flex-row items-center gap-3 border-b border-border px-4">
      <Each of={props.items} key={(t) => t.value}>
        {(t) => (
          <View
            class="h-9 shrink-0 flex-row items-center border-b-[2px]"
            classList={{
              "border-primary": props.value === t().value,
              "border-transparent": props.value !== t().value,
            }}
            onPress={() => props.onChange(t().value)}
          >
            <Text
              class="text-[12px] leading-[19px]"
              classList={{
                "font-semibold text-foreground": props.value === t().value,
                "text-ink-2": props.value !== t().value,
              }}
              style={{ numberOfLines: 1 }}
            >
              {t().label}
            </Text>
            <If when={t().count !== undefined}>
              <Text class="ml-1 text-[10px] leading-[16px] text-ink-3">{String(t().count ?? "")}</Text>
            </If>
          </View>
        )}
      </Each>
      <View class="flex-1" />
      {props.right}
    </View>
  );
}

/**
 * 受控数字输入：显示当前值，编辑时校验区间并即时写回。
 * 适合设置页的「刷新间隔」这类有明确上下界的数值项。
 */
export function NumberField(props: {
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  const draft = signal(String(props.value));
  effect(() => {
    draft.set(String(props.value));
  });
  const commit = (text: string) => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      draft.set(String(props.value));
      return;
    }
    const clamped = Math.min(props.max, Math.max(props.min, parsed));
    props.onChange(clamped);
    draft.set(String(clamped));
  };
  return (
    <View class="flex-row items-center gap-1.5">
      <View class="w-[92px] rounded-(--radius-control) border border-border bg-card px-2 py-1">
        <Input
          value={draft()}
          onChange={({ value }) => draft.set(value)}
          onBlur={() => commit(draft())}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(draft());
          }}
          class="w-full border-0 bg-transparent text-right text-[12px] text-foreground"
        />
      </View>
      <Text class="w-[26px] text-[11px] text-ink-3">{props.unit}</Text>
    </View>
  );
}
