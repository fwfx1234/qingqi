// JSON 解析的纯展示函数：快捷键修饰符、常用路径建议、状态栏文案。
//
// 这里不碰 signal / 宿主 API，方便视图与模型共用，也方便单独验证边界输入。
import { platform } from "nsh";
import type { JsonErrorInfo, JsonRunResult, JsonStats } from "../../src/sdk";

/** 平台修饰键：macOS 用 ⌘，其余用 Ctrl+（与原实现一致）。 */
export const MOD = platform.os === "macos" ? "⌘" : "Ctrl+";

/**
 * 从已解析的输出里取顶层键，生成「常用路径」建议。
 *
 * 输出不是合法 JSON 时返回空数组：结果区可能显示错误信息或纯文本，不能因此报错。
 */
export function suggestPaths(output: string): string[] {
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

/** 一次运行的提示文案：错误带行列，成功直接用 Rust 返回的状态。 */
export function runNotice(result: JsonRunResult): string {
  return result.error
    ? `${result.error.message} · 第 ${result.error.line} 行 ${result.error.column} 列`
    : result.status;
}

/** 状态栏左侧：无结果 / 有错误 / 有统计三种状态。 */
export function statusLeft(error?: JsonErrorInfo, stats?: JsonStats): string {
  if (error) return `无效 JSON · 第 ${error.line} 行`;
  if (!stats) return "等待输入";
  const kind = stats.kind === "array" ? "数组" : stats.kind === "object" ? "对象" : stats.kind;
  return `有效 JSON · ${stats.lineCount} 行 · ${kind} · 深度 ${stats.depth}`;
}
