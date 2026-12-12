/**
 * 宿主 API 的统一错误构造与识别。
 *
 * 所有 `qingqi.*` 能力失败时抛 {@link HostError}，插件用 {@link isHostError}
 * 识别后按 `code` 分支处理，不依赖魔法字符串或 `error` 返回字段。
 * 契约定义见 `types.ts`。
 */
import type { ErrorCode, HostError } from "./types";

/**
 * 构造一个宿主 API 错误。所有 `qingqi.*` 方法失败时抛这个类型。
 *
 * @param code 机器可读错误码，供 `isHostError()` 之后分支处理。
 * @param message 面向插件作者的原因描述。
 * @param opts.retryable 是否值得稍后重试（超时、忙、网络为 true）。
 * @param opts.details 诊断上下文（路径、命令、响应码等）。
 * @returns 带 `code` / `retryable` / `details` 的错误对象。
 */
export function hostError(
  code: ErrorCode,
  message: string,
  opts?: { retryable?: boolean; details?: Record<string, unknown> }
): HostError {
  return Object.assign(new Error(message), {
    code,
    retryable: opts?.retryable ?? false,
    details: opts?.details,
    name: "HostError" as const,
  });
}

/**
 * 判断一个异常是否宿主 API 抛出的 {@link HostError}。
 *
 * @param value 待识别的任意值。
 * @returns 是宿主错误时返回 true，并收窄为 {@link HostError}。
 * @example
 * ```ts
 * try {
 *   await qingqi.fs.read("/etc/secret");
 * } catch (error) {
 *   if (isHostError(error) && error.code === "E_PERMISSION") {
 *     showTip("没有读取权限");
 *   }
 * }
 * ```
 */
export function isHostError(value: unknown): value is HostError {
  return (
    value instanceof Error &&
    (value as { name?: string }).name === "HostError" &&
    typeof (value as { code?: string }).code === "string"
  );
}

/**
 * 把底层异常包装为 HostError；已经是 HostError 则原样透传。
 *
 * @param error 捕获到的原始异常。
 * @param code 包装后使用的错误码。
 * @param message 面向插件作者的错误描述。
 * @returns 统一的宿主错误对象。
 */
export function asHostError(error: unknown, code: ErrorCode, message: string): HostError {
  if (isHostError(error)) return error;
  return hostError(code, message, {
    details: { cause: error instanceof Error ? error.message : String(error) },
  });
}
