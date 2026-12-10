// JSON 解析（设计稿 s04）：默认 JSONPath 工作区，压缩 / 格式化 / 校验是按钮，无 Tab。
//
// 版面：46 高工具栏（三个模式按钮 + 路径输入 + 查询）→ 双栏工作区（左 1.1 源 / 右 1 结果）
// → 36 高状态栏（内联）或 26 高状态栏（独立窗口）。
// 解析、查询、统计全部由 Rust `Json.process` 完成，TSX 只负责展示与交互。
import { Clipboard, Text, View, platform, signal } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";
import { Btn, BtnText, JsonCode, Pill, SecLabel } from "../../src/ui/Kit";
import type { JsonOp, JsonRunResult, PluginContext } from "../../src/sdk";

const MOD = platform.os === "macos" ? "⌘" : "Ctrl+";

/** 从已解析的输出里取顶层键，生成「常用路径」建议（纯 UI 辅助）。 */
function suggestPaths(output: string): string[] {
  if (!output) return [];
  let value: unknown;
  try {
    value = JSON.parse(output);
  } catch {
    return [];
  }
  if (Array.isArray(value)) {
    const first = value[0];
    if (first && typeof first === "object") {
      return Object.keys(first as Record<string, unknown>).slice(0, 3).map((key) => `$[*].${key}`);
    }
    return ["$[0]", "$[*]"];
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>);
    const paths = keys.slice(0, 4).map((key) => `$.${key}`);
    const arrayKey = keys.find((key) => Array.isArray((value as Record<string, unknown>)[key]));
    if (arrayKey) paths.push(`$.${arrayKey}[*]`);
    return paths.slice(0, 5);
  }
  return [];
}

export function JsonParser(props: { ctx?: PluginContext }) {
  const qingqi = props.ctx?.qingqi;
  const inline = Boolean(props.ctx?.inline);
  const seed = (props.ctx?.input ?? "").trim();
  const source = signal(/^[\[{"]/.test(seed) ? seed : "");
  const query = signal("$.items[*]");
  const result = signal<JsonRunResult | null>(null);
  const mode = signal<JsonOp>("query");
  const notice = signal("");

  const run = (next: JsonOp) => {
    mode.set(next);
    const input = source();
    if (!qingqi || !input.trim()) {
      result.set(null);
      notice.set(input.trim() ? "宿主不可用" : "先粘贴或输入 JSON");
      return;
    }
    const out = qingqi.data.json.run(input, next === "query" ? query() : "", next);
    result.set(out);
    notice.set(out.error ? `${out.error.message} · 第 ${out.error.line} 行 ${out.error.column} 列` : out.status);
    if (next === "query" && !out.error && out.output) {
      void qingqi.clipboard.writeText(out.output);
      notice.set(`${out.status} · 命中 ${out.matches} 项 · 已复制`);
    }
  };

  const copy = () => {
    const value = result()?.output || source();
    if (!qingqi || !value) {
      notice.set("没有可复制的内容");
      return;
    }
    void qingqi.clipboard.writeText(value);
    notice.set("已复制结果");
  };

  const clear = () => {
    source.set("");
    result.set(null);
    notice.set("已清空");
  };

  const paste = async () => {
    const text = await Clipboard.readText();
    if (!text) {
      notice.set("剪贴板中没有文本");
      return;
    }
    source.set(text);
    run("query");
  };

  const paths = () => suggestPaths(result()?.output ?? "");
  const stats = () => result()?.stats;
  const error = () => result()?.error;

  const statusLeft = () => {
    const err = error();
    if (err) return `无效 JSON · 第 ${err.line} 行`;
    const info = stats();
    if (!info) return "等待输入";
    const kind = info.kind === "array" ? "数组" : info.kind === "object" ? "对象" : info.kind;
    return `有效 JSON · ${info.lineCount} 行 · ${kind} · 深度 ${info.depth}`;
  };

  return (
    <View class="flex-1 flex-col bg-background">
      {/* 工具栏：46 高，模式按钮 + 路径 + 查询 + 文本动作 */}
      <View class="h-[46px] shrink-0 flex-row items-center gap-2 border-b border-border px-4">
        <Btn label="压缩" compact onPress={() => run("compact")} />
        <Btn label="格式化" compact onPress={() => run("format")} />
        <Btn label="校验" compact onPress={() => run("validate")} />
        <View class="ml-1.5 h-8 flex-1 flex-row items-center rounded-[6px] border border-input bg-card px-2.5">
          <Text class="mr-1 font-mono text-[12px] text-ink-3">$</Text>
          <Input2 testID="json-query" value={query()} onChange={(v) => query.set(v)} onSubmit={() => run("query")} />
        </View>
        <Btn label="查询" tone="primary" compact onPress={() => run("query")} />
        <BtnText label="清空" tone="muted" onPress={clear} />
        <BtnText label="复制结果" onPress={copy} />
      </View>

      {/* 工作区：左 1.1 源 / 右 1 结果 */}
      <View class="flex-1 flex-row min-h-0">
        <View class="flex-[1.1] min-w-0 flex-col border-r border-border bg-card/80 px-4 py-3">
          <View class="flex-row items-center gap-2">
            <SecLabel text="JSON 源" />
            <View class="flex-1" />
            <BtnText label="粘贴" tone="muted" onPress={() => void paste()} />
            <If when={source().length > 0}>
              <Text class="text-[11px] leading-[16px] text-ink-3">{`${source().length} 字符`}</Text>
            </If>
          </View>
          <View class="mt-2 flex-1 min-h-0 rounded-[6px] bg-card">
            <Input2
              testID="json-source"
              value={source()}
              onChange={(v) => source.set(v)}
              onSubmit={() => run(mode())}
              multiline
              placeholder='粘贴 JSON，例如 {"items": [{"sku": "SKU-77"}]}'
            />
          </View>
          <Text class="mt-2.5 text-[11px] leading-[16px] text-ink-3">
            {`${MOD}V 粘入 · 支持 50 MB 以内 · 结果与输入都留在本机`}
          </Text>
        </View>

        <View class="flex-1 min-w-0 flex-col px-4 py-3">
          <View class="flex-row items-center gap-2">
            <SecLabel text="JSONPath 结果" />
            <View class="flex-1" />
            <If when={result() && !error()}>
              <Pill
                tone="acc"
                mono
                text={`${query() || "$"} · 命中 ${result()?.matches ?? 0} 项`}
              />
            </If>
          </View>

          <If when={error()}>
            <View class="mt-2 rounded-[6px] border border-destructive/[0.28] border-l-2 border-l-destructive bg-destructive/[0.08] px-3 py-2.5">
              <Text class="text-[13px] leading-[19px] font-semibold text-foreground">
                {error()?.phase === "query" ? "查询失败" : "JSON 无效"}
              </Text>
              <Text class="mt-1 text-[12px] leading-[17px] text-ink-2">{error()?.message ?? ""}</Text>
              <Text class="mt-1 text-[11px] leading-[16px] text-ink-3">
                {`第 ${error()?.line ?? 0} 行 · 第 ${error()?.column ?? 0} 列`}
              </Text>
            </View>
          </If>

          <If when={!error()}>
            <View class="mt-2 flex-1 min-h-0">
              <If when={result() && result()!.output.length > 0}>
                <JsonCode text={result()!.output} gutter class="flex-1" />
              </If>
              <If when={!result() || result()!.output.length === 0}>
                <View class="flex-1 items-center justify-center gap-1">
                  <Text class="text-[13px] leading-[19px] font-semibold text-foreground">结果会显示在这里</Text>
                  <Text class="text-[11px] leading-[16px] text-ink-2">
                    粘贴 JSON 后点「查询」，或用上方按钮格式化 / 压缩 / 校验
                  </Text>
                </View>
              </If>
            </View>
          </If>

          <If when={paths().length > 0}>
            <View class="mt-3 shrink-0 flex-col gap-1.5">
              <SecLabel text="常用路径" />
              <View class="flex-row flex-wrap gap-1.5">
                <Each of={paths()} key={(path) => path}>
                  {(path) => (
                    <Pill
                      mono
                      text={path()}
                      tone={query() === path() ? "acc" : "default"}
                      onPress={() => {
                        query.set(path());
                        run("query");
                      }}
                    />
                  )}
                </Each>
              </View>
            </View>
          </If>

          <Text class="mt-3 shrink-0 text-[11px] leading-[16px] text-ink-3">
            {`${MOD}↵ 运行查询 · 结果自动复制`}
          </Text>
        </View>
      </View>

      {/* 状态栏：内联 36 / 窗口 26 */}
      <If when={inline}>
        <View class="h-9 shrink-0 flex-row items-center gap-4 border-t border-border/70 px-[22px]">
          <View class="flex-row items-center gap-1.5">
            <View
              class="h-[5px] w-[5px] rounded-full"
              classList={{
                "bg-primary": !error(),
                "bg-destructive": Boolean(error()),
              }}
            />
            <Text class="text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 1 }}>
              {statusLeft()}
            </Text>
          </View>
          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {notice() || `${MOD}↵ 运行查询`}
          </Text>
        </View>
      </If>
      <If when={!inline}>
        <View class="h-[26px] shrink-0 flex-row items-center gap-3 border-t border-border bg-secondary px-3.5">
          <View class="flex-row items-center gap-1.5">
            <View
              class="h-[5px] w-[5px] rounded-full"
              classList={{ "bg-primary": !error(), "bg-destructive": Boolean(error()) }}
            />
            <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
              {statusLeft()}
            </Text>
          </View>
          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {notice() || "UTF-8 · LF"}
          </Text>
        </View>
      </If>
    </View>
  );
}

/** 工具栏里的路径输入：去掉 Input 自带描边，融进 32 高的 field 容器。 */
function Input2(props: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  multiline?: boolean;
  placeholder?: string;
  testID?: string;
}): JSX.Element {
  return (
    <Input
      testID={props.testID}
      value={props.value}
      onChange={(e: { value: string }) => props.onChange(e.value)}
      onKeyDown={(e: { key: string; modifiers: { platform: boolean } }) => {
        if (e.key === "Enter" && (!props.multiline || e.modifiers.platform)) props.onSubmit?.();
      }}
      multiline={props.multiline ?? false}
      placeholder={props.placeholder ?? ""}
      class={
        props.multiline
          ? "flex-1 rounded-[6px] border border-transparent bg-transparent px-2 py-2 font-mono text-[12px] leading-[17px] text-ink-2"
          : "flex-1 border-0 bg-transparent font-mono text-[12px] leading-[17px] text-foreground"
      }
    />
  );
}
