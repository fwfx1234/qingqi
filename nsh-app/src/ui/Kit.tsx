// 设计系统控件库：度量与观感逐项对齐 docs/design/refactor/03-ui-design.html。
//
// 约定（与设计稿 CSS 一一对应）：
// - 圆角：控件 6 / 卡片 10 / 面板 14 / 窗口 16（theme.json 提供 token）
// - 字号：11 / 12 / 13 / 15 / 20，行高 16 / 17 / 19 / 22 / 28（固定 px，抵消字体 ascender 差异）
// - 颜色只走语义 token：primary=青瓷、accent=青瓷浅底、secondary=侧栏、muted=悬停、destructive/success/warning
// - 所有按钮、标签单行不收缩（white-space:nowrap 等价于 shrink-0 + numberOfLines:1）
//
// 插件只组合这里导出的控件，不重复手写裸色块，避免包化后 UI 漂移。
import { Scroll, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

// ─────────────────────────────────────────────────────────────────────────────
// 基础排版
// ─────────────────────────────────────────────────────────────────────────────

/** 小节标题：11px 大写字距标签，等同于设计稿 `.sec-label`。 */
export function SecLabel(props: { text: string; class?: string }) {
  return (
    <Text class={"text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3 " + (props.class ?? "")}>
      {props.text}
    </Text>
  );
}

/** 单行文本：超长省略，不折行（设计稿所有标题/副标题的默认行为）。 */
export function Line(props: { text: string; class?: string }) {
  return (
    <Text class={props.class} style={{ numberOfLines: 1 }}>
      {props.text}
    </Text>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 按钮
// ─────────────────────────────────────────────────────────────────────────────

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

// ─────────────────────────────────────────────────────────────────────────────
// 输入与选择
// ─────────────────────────────────────────────────────────────────────────────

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
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  class?: string;
}) {
  return (
    <View class={"shrink-0 flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px] " + (props.class ?? "")}>
      <Each of={props.options} key={(o) => o.value}>
        {(o) => (
          <View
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

// ─────────────────────────────────────────────────────────────────────────────
// 标牌与状态
// ─────────────────────────────────────────────────────────────────────────────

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

// ─────────────────────────────────────────────────────────────────────────────
// 内容区
// ─────────────────────────────────────────────────────────────────────────────

/** 等宽代码块（`.code`）：12/17，可滚动。 */
export function CodeBlock(props: { text: string; class?: string; maxHeight?: number }) {
  return (
    <Scroll class={"shrink-0 rounded-[6px] border border-border bg-card " + (props.class ?? "")}
      style={props.maxHeight ? { maxHeight: props.maxHeight } : undefined}>
      <Text class="p-2.5 font-mono text-[12px] leading-[17px] text-ink-2">{props.text}</Text>
    </Scroll>
  );
}

/** JSON 语法着色片段：键青瓷、字符串绿、数字红、标点次要色（对应 `.code .k/.s/.n`）。 */
interface JsonSpan {
  text: string;
  cls: string;
}

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

/** 把一段 JSON 切成带颜色的片段；超过 20 万字符时退回纯文本，避免渲染卡顿。 */
function tokenizeJson(text: string): JsonSpan[][] {
  const lines = text.split("\n");
  return lines.map((line) => {
    const spans: JsonSpan[] = [];
    let last = 0;
    JSON_TOKEN.lastIndex = 0;
    for (let m = JSON_TOKEN.exec(line); m; m = JSON_TOKEN.exec(line)) {
      if (m.index > last) spans.push({ text: line.slice(last, m.index), cls: "text-ink-2" });
      if (m[1] !== undefined) {
        const isKey = m[2] !== undefined;
        spans.push({ text: m[1], cls: isKey ? "text-primary" : "text-success" });
        if (isKey) spans.push({ text: m[2], cls: "text-ink-2" });
      } else if (m[3] !== undefined) {
        spans.push({ text: m[3], cls: "text-destructive" });
      } else {
        spans.push({ text: m[4], cls: "text-destructive" });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) spans.push({ text: line.slice(last), cls: "text-ink-2" });
    return spans;
  });
}

/** JSON 高亮代码块：按行渲染，键 / 字符串 / 数字分色，与设计稿 JSON 工作区一致。 */
export function JsonCode(props: { text: string; maxHeight?: number; class?: string; gutter?: boolean }) {
  const rows = tokenizeJson(props.text);
  const plain = props.text.length > 200_000;
  return (
    <Scroll class={"shrink-0 rounded-[6px] " + (props.class ?? "")}
      style={props.maxHeight ? { maxHeight: props.maxHeight } : undefined}>
      <View class="py-2">
        <If when={plain}>
          <Text class="px-2.5 font-mono text-[12px] leading-[17px] text-ink-2">{props.text}</Text>
        </If>
        <If when={!plain}>
          <Each of={rows} key={(_row, index) => index}>
            {(row, index) => (
              <View class="flex-row px-2.5">
                <If when={props.gutter ?? false}>
                  <Text class="w-[26px] shrink-0 font-mono text-[12px] leading-[17px] text-ink-3">{String(index() + 1)}</Text>
                </If>
                <Text class="flex-1 font-mono text-[12px] leading-[17px] text-ink-2">
                  <Each of={row()} key={(_span, i) => i}>
                    {(span) => <Text class={span().cls}>{span().text}</Text>}
                  </Each>
                </Text>
              </View>
            )}
          </Each>
        </If>
      </View>
    </Scroll>
  );
}

/** 表格头/行（`.mini-table`）：11px，描边分隔。 */
export function MiniHead(props: { cols: { label: string; w?: number }[] }) {
  return (
    <View class="shrink-0 flex-row items-center border-b border-border">
      <Each of={props.cols} key={(c) => c.label}>
        {(c) => (
          <View class="px-2 py-1.5" style={{ width: c().w }}>
            <Text class="text-[11px] leading-[16px] tracking-[0.04em] text-ink-3" style={{ numberOfLines: 1 }}>
              {c().label}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** 表格行：列宽与表头对齐，最后一行不描边。 */
export function MiniRow(props: {
  cells: { text: string; w?: number; mono?: boolean; tone?: "default" | "strong" | "primary" | "danger" | "ok" | "faint"; flex?: boolean }[];
  selected?: boolean;
  onPress?: () => void;
  last?: boolean;
}) {
  return (
    <View
      class="shrink-0 flex-row items-center"
      classList={{
        "border-b border-border": !(props.last ?? false),
        "bg-accent": props.selected ?? false,
      }}
      onPress={props.onPress}
    >
      <Each of={props.cells} key={(cell, index) => `${index}-${cell.text}`}>
        {(cell) => (
          <View class="px-2 py-[7px]" style={{ width: cell().w }}>
            <Text
              class={"text-[11px] leading-[19px] " + (cell().mono ? "font-mono " : "")}
              classList={{
                "text-ink-2": (cell().tone ?? "default") === "default",
                "text-foreground": cell().tone === "strong",
                "text-primary": cell().tone === "primary",
                "text-destructive": cell().tone === "danger",
                "text-success": cell().tone === "ok",
                "text-ink-3": cell().tone === "faint",
              }}
              style={{ numberOfLines: 1 }}
            >
              {cell().text}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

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

// ─────────────────────────────────────────────────────────────────────────────
// 弹层
// ─────────────────────────────────────────────────────────────────────────────

/** 浮层面板（`.popover`）：420 宽、14 圆角、可拆头/体/脚。 */
export function Popover(props: {
  title: string;
  children: JSX.Element;
  footer?: JSX.Element;
  onClose?: () => void;
  width?: number;
}) {
  return (
    <View
      class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 70 }}
      onPress={props.onClose}
    >
      <View
        class="rounded-[14px] border border-input bg-card shadow-2xl"
        style={{ width: props.width ?? 420 }}
        onPress={() => {}}
      >
        <View class="flex-row items-center border-b border-border px-[18px] py-3.5">
          <Text class="flex-1 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
            {props.title}
          </Text>
          <If when={props.onClose}>
            <Text class="text-[13px] text-ink-3" onPress={props.onClose}>
              ✕
            </Text>
          </If>
        </View>
        <View class="gap-3 px-[18px] py-4">{props.children}</View>
        <If when={props.footer}>
          <View class="flex-row justify-end gap-2.5 border-t border-border px-[18px] py-3">{props.footer}</View>
        </If>
      </View>
    </View>
  );
}

/** 表单行：92 宽标签 + 值（`.form-row`）。 */
export function FormRow(props: { label: string; w?: number; children?: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-3">
      <Text
        class="shrink-0 text-[12px] leading-[17px] text-ink-2"
        style={{ numberOfLines: 1, width: props.w ?? 92 }}
      >
        {props.label}
      </Text>
      {props.children}
    </View>
  );
}
