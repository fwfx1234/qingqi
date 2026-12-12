// 宿主 API 共享辅助：原生结果解析、错误包装与字段归一化。
// 各命名空间工厂复用这里的 unwrap / jsonRun / toCaptureRule，避免重复实现。
import { Json } from "qingqi-native";
import type { HostOutcome } from "qingqi-native";
import type { CaptureRule, ErrorCode } from "../types";
import { hostError } from "../errors";

/**
 * 解析 Rust 宿主能力的结果；`ok` 为 false 时抛 HostError。
 * @typeParam T 期望的结果类型。
 * @param outcome 原生模块返回的统一结果对象。
 * @param code 失败时使用的错误码。
 * @param action 当前动作名，用于拼错误信息。
 * @returns 解析后的结果数据。
 * @throws {@link HostError} 原生层报告失败或返回数据无法解析。
 */
export function unwrap<T>(outcome: HostOutcome, code: ErrorCode, action: string): T {
  if (!outcome.ok) {
    throw hostError(code, `${action}：${outcome.error}`, { details: { action, native: outcome.error } });
  }
  try {
    return JSON.parse(outcome.data || "{}") as T;
  } catch {
    throw hostError("E_INTERNAL", `${action}：原生层返回了无法解析的数据`, {
      details: { action, raw: outcome.data },
    });
  }
}

/**
 * 调用原生 JSON 处理；解析/查询失败时抛 HostError 而不是返回 error 字段。
 * @param input JSON 文本。
 * @param queryText 查询表达式，非 query 模式时传空串。
 * @param mode 处理模式。
 * @returns 处理后的 JSON 文本。
 * @throws {@link HostError} 输入为空、JSON 非法或查询失败。
 */
export function jsonRun(input: string, queryText: string, mode: "format" | "compact" | "validate" | "query"): string {
  if (!input.trim()) throw hostError("E_INVALID", "请输入 JSON");
  const result = Json.process(input, queryText, mode);
  if (result.error) {
    throw hostError("E_INVALID", result.error.message, {
      details: { line: result.error.line, column: result.error.column, phase: result.error.phase },
    });
  }
  return result.output;
}

/**
 * 按扩展名猜输出格式：`compressFile` 未显式指定 `format` 时使用。
 * @param path 目标文件路径。
 * @returns `"jpeg"` / `"webp"` / `"png"`。
 */
export function guessFormat(path: string): string {
  const dot = path.lastIndexOf(".");
  const ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  if (ext === "webp") return "webp";
  return "png";
}

/**
 * 把 Rust 侧规则对象收敛成契约里的 CaptureRule。
 * @param rule 原生模块返回的规则。
 * @returns 可直接交给插件使用的规则对象。
 */
export function toCaptureRule(rule: {
  id: number;
  kind: string;
  pattern: string;
  method: string;
  enabled: boolean;
  status: number;
  body: string;
  target: string;
  hits: number;
}): CaptureRule {
  const kind =
    rule.kind === "rewrite" || rule.kind === "block" || rule.kind === "breakpoint" ? rule.kind : "mock";
  return {
    id: rule.id,
    kind,
    pattern: rule.pattern,
    method: rule.method,
    enabled: rule.enabled,
    status: rule.status,
    body: rule.body,
    target: rule.target,
    hits: rule.hits,
  };
}
