// API 调试器的发送状态：真实 fetch、响应、超时与响应格式化。
//
// 只负责「把当前请求发出去并保存响应」，集合与环境变量由 use-workspace 提供。
import { signal } from "nsh";
import type { Signal } from "nsh";
import { buildUrl, interpolate, type KV, type Response } from "./types";
import type { WorkspaceModel } from "./use-workspace";

/** 请求超时（毫秒）：与旧实现一致，避免界面永久停在「发送中」。 */
const TIMEOUT_MS = 30_000;

/** 发送模型：在 `useApiDebugger` 里调用一次。 */
export function useSender(notice: Signal<string>, workspace: WorkspaceModel) {
  const response = signal<Response | null>(null);
  const sending = signal(false);
  const responseTab = signal("body");

  const clear = () => response.set(null);

  const send = async () => {
    const request = workspace.current();
    if (!request.url.trim()) {
      notice.set("请填写请求地址");
      return;
    }

    const headers = new Headers();
    for (const header of request.headers) {
      if (header.enabled && header.key) headers.set(header.key, interpolate(header.value, workspace.vars()));
    }
    if (request.authMode === "bearer" && request.token) {
      headers.set("Authorization", `Bearer ${interpolate(request.token, workspace.vars())}`);
    } else if (request.authMode === "basic" && (request.username || request.password)) {
      headers.set("Authorization", `Basic ${btoa(`${request.username}:${request.password}`)}`);
    }
    const bodyText = interpolate(request.body, workspace.vars());
    if (bodyText && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    sending.set(true);
    notice.set("正在发送…");
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(buildUrl(request, workspace.vars()), {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : bodyText || undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      const list: KV[] = [];
      res.headers.forEach((value, key) => list.push({ key, value, enabled: true }));
      response.set({
        status: res.status,
        statusText: res.statusText,
        time: Date.now() - started,
        size: text.length,
        headers: list,
        body: text,
      });
      notice.set(`${res.status} ${res.statusText}`);
      responseTab.set("body");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      response.set(null);
      notice.set(message.includes("abort") ? "请求超时（30 秒）" : `请求失败：${message}`);
    } finally {
      clearTimeout(timer);
      sending.set(false);
    }
  };

  /** 把响应体按 2 空格缩进重排；不是合法 JSON 时只提示，不破坏原响应。 */
  const formatResponse = () => {
    const res = response();
    if (!res) return;
    try {
      response.set({ ...res, body: JSON.stringify(JSON.parse(res.body), null, 2) });
      notice.set("响应已格式化");
    } catch {
      notice.set("响应不是 JSON，无法格式化");
    }
  };

  return {
    response,
    sending,
    responseTab,
    send,
    clear,
    formatResponse,
  };
}

/** 发送模型类型。 */
export type SenderModel = ReturnType<typeof useSender>;
