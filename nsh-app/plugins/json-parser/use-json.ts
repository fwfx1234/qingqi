// JSON 解析的模型：源文本、查询表达式、运行结果与四个动作。
//
// 解析、查询、统计全部由 Rust `Json.process` 完成，这里只保存界面状态并转成
// 用户能看懂的提示；视图通过模型读取 signal，不直接碰 qingqi。
import { Clipboard, signal } from "nsh";
import type { JsonOp, JsonRunResult, PluginContext } from "../../src/sdk";
import { runNotice, statusLeft, suggestPaths } from "./format";

/** JSON 解析模型：在 `JsonParser` 渲染期调用一次。 */
export function useJson(ctx?: PluginContext) {
  const qingqi = ctx?.qingqi;
  /** 是否内联画布：状态栏高度与右侧提示不同，属于布局信息。 */
  const inline = Boolean(ctx?.inline);
  const seed = (ctx?.input ?? "").trim();
  // 启动器可以把搜索词直接当 JSON 源传入；不像 JSON 开头的内容不自动填充。
  const source = signal(/^[\[{"]/.test(seed) ? seed : "");
  const query = signal("$.items[*]");
  const result = signal<JsonRunResult | null>(null);
  const mode = signal<JsonOp>("query");
  const notice = signal("");

  const error = () => result()?.error;
  const stats = () => result()?.stats;
  const status = () => statusLeft(error(), stats());
  const paths = () => suggestPaths(result()?.output ?? "");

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
    notice.set(runNotice(out));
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

  return {
    inline,
    source,
    query,
    result,
    mode,
    notice,
    error,
    stats,
    status,
    paths,
    run,
    copy,
    clear,
    paste,
  };
}

/** 模型类型：工具栏、两个面板与状态栏都只依赖它。 */
export type JsonModel = ReturnType<typeof useJson>;
