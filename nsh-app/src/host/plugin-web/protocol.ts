// 插件 WebView 的消息协议：页面 → 宿主的一次能力调用 / 标题摘要。
//
// 只做解析与错误归一化，不碰 WebView 生命周期；宿主侧状态在 use-plugin-web.ts。
import type { PluginContext } from "../../sdk/types";
import { isHostError } from "../../sdk/host-api";

/** 插件发来的一次能力调用。 */
export interface CallMessage {
  kind: "call";
  /** 请求序号，宿主原样带回。 */
  seq: number;
  /** 点号路径，例如 `media.image.probe`。 */
  path: string;
  /** 位置参数。 */
  args?: unknown[];
}

/** 插件发来的一次界面事件（标题栏摘要等）。 */
export interface NoteMessage {
  kind: "note";
  text?: string;
}

/** 插件页面完成首帧：宿主此时才撤掉加载层，避免露出页面的空白底。 */
export interface ReadyMessage {
  kind: "ready";
}

/** 宿主注入页面的会话信息。 */
export interface SessionPayload {
  input: string;
  form: "inline" | "window";
  id: string;
  accent: string;
}

/** 解析页面消息；非 JSON 或未知类型返回 null（页面日志之类直接忽略）。 */
export function parseMessage(data: string): CallMessage | NoteMessage | ReadyMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const message = parsed as { kind?: unknown };
  return message.kind === "call" || message.kind === "note" || message.kind === "ready"
    ? (parsed as CallMessage | NoteMessage | ReadyMessage)
    : null;
}

/** 把点号路径解析成宿主 API 上的函数，并绑定正确的 `this`。 */
export function resolve(api: unknown, path: string): ((...args: unknown[]) => unknown) | null {
  const parts = path.split(".");
  let target: unknown = api;
  for (let index = 0; index < parts.length; index += 1) {
    if (target === null || target === undefined) return null;
    const holder = target as Record<string, unknown>;
    const next = holder[parts[index]];
    if (next === undefined) return null;
    if (index === parts.length - 1) {
      return typeof next === "function" ? (next as (...args: unknown[]) => unknown).bind(holder) : null;
    }
    target = next;
  }
  return null;
}

/** 把异常整理成页面能显示的 `{code, message}`。 */
export function describeError(error: unknown): { code: string; message: string } {
  if (isHostError(error)) return { code: error.code, message: error.message };
  if (error instanceof Error) return { code: "E_INTERNAL", message: error.message };
  return { code: "E_INTERNAL", message: String(error) };
}

/** 页面收到的一次 settle 回包。 */
export function settleScript(payload: {
  seq: number;
  ok: boolean;
  value?: unknown;
  error?: { code: string; message: string };
}): string {
  return `window.__qingqiSettle(${JSON.stringify({ kind: "settle", ...payload })})`;
}

/** 会话注入脚本。 */
export function sessionScript(payload: SessionPayload): string {
  return `window.__qingqiSession && window.__qingqiSession(${JSON.stringify(payload)})`;
}

/** 宿主上下文 → 注入页面的会话信息。 */
export function sessionOf(id: string, ctx: PluginContext): SessionPayload {
  return {
    input: ctx.input ?? "",
    form: ctx.window ? "window" : "inline",
    id,
    accent: "#3E7C74",
  };
}
