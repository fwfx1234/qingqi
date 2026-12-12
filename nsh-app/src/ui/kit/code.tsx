// 设计系统控件库（五）：代码与表格。
//
// 代码块 / JSON 高亮 / 迷你表格：等宽 12/17，表格 11px 描边分隔。
import { Scroll, Text, View } from "nsh";
import { tokenizeJson } from "../json-highlight";

/** 等宽代码块（`.code`）：12/17，可滚动。 */
export function CodeBlock(props: { text: string; class?: string; maxHeight?: number }) {
  return (
    <Scroll class={"shrink-0 rounded-[6px] border border-border bg-card " + (props.class ?? "")}
      style={props.maxHeight ? { maxHeight: props.maxHeight } : undefined}>
      <Text class="p-2.5 font-mono text-[12px] leading-[17px] text-ink-2">{props.text}</Text>
    </Scroll>
  );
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
