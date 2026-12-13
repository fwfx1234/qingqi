// 插件会话与上下文：形态判定、内联输入、contextFor。
import { Window } from "nsh/desktop";
import type { PluginContext } from "../../sdk/types";
import { cachedHostApi } from "../../sdk/host-api";
import { definitionOf } from "../registry";
import { scheduleInlineIdle } from "./idle";
import { detachInline, attachToInline } from "./windows";
import {
  inlineSession,
  windows,
  inlineHeights,
  inlineListeners,
  inlineCallbacks,
  inlineOwners,
  setHeaderNote,
  setHeaderExtra,
  type Form,
} from "./state";

export function hostApiFor(pluginId: string) {
  return cachedHostApi(pluginId);
}

export function formOf(pluginId: string): Form | "none" {
  const def = definitionOf(pluginId);
  if (!def) return "none";
  return (def.manifest.form ?? "inline") as Form;
}

export function inlineHeightOf(pluginId: string): number {
  const def = definitionOf(pluginId);
  const fallback = def?.manifest.inline?.defaultHeight ?? 320;
  return inlineHeights()[pluginId] ?? fallback;
}

export function setInlineHeight(pluginId: string, height: number): void {
  inlineHeights.update((map) => ({ ...map, [pluginId]: Math.max(180, Math.min(900, height)) }));
}

export function onInlineInput(cb: (pluginId: string, text: string) => void): () => void {
  inlineListeners.add(cb);
  return () => inlineListeners.delete(cb);
}

/** 每个插件只向全局输入通道注册一次；插件侧可以反复订阅 / 取消。 */
function ensureInlineOwner(pluginId: string): void {
  if (inlineOwners.has(pluginId)) return;
  const owner = (id: string, text: string) => {
    if (id !== pluginId) return;
    const callbacks = inlineCallbacks.get(pluginId);
    if (!callbacks) return;
    for (const cb of [...callbacks]) {
      try {
        cb(text);
      } catch {
        // 单个插件的输入回调异常不影响宿主。
      }
    }
  };
  inlineOwners.set(pluginId, owner);
  inlineListeners.add(owner);
}

function subscribeInlineInput(pluginId: string, cb: (text: string) => void): () => void {
  ensureInlineOwner(pluginId);
  let callbacks = inlineCallbacks.get(pluginId);
  if (!callbacks) {
    callbacks = new Set();
    inlineCallbacks.set(pluginId, callbacks);
  }
  callbacks.add(cb);
  return () => {
    callbacks?.delete(cb);
    if (callbacks?.size === 0) inlineCallbacks.delete(pluginId);
  };
}

export function setInlineInput(text: string): void {
  const session = inlineSession();
  if (!session) return;
  inlineSession.set({ ...session, input: text });
  // 打字说明还在使用：把内联会话的 5 分钟回收计时往后推。
  scheduleInlineIdle(session.pluginId);
  for (const listener of inlineListeners) {
    try {
      listener(session.pluginId, text);
    } catch {
      // 插件输入回调异常不影响启动器。
    }
  }
}

export function contextFor(
  pluginId: string,
  form: Form,
  windowId?: string
): PluginContext {
  const inline = form === "inline";
  return {
    qingqi: hostApiFor(pluginId),
    id: pluginId,
    get featureId() { return inline ? inlineSession()?.featureId : windows.get(windowId ?? "")?.featureId; },
    get input() {
      return inline ? inlineSession()?.input ?? "" : windows.get(windowId ?? "")?.input ?? "";
    },
    inline: inline
      ? {
          height: () => inlineHeightOf(pluginId),
          setHeight: (height) => setInlineHeight(pluginId, height),
          input: () => inlineSession()?.input ?? "",
          onInput: (cb) => subscribeInlineInput(pluginId, cb),
          detach: async () => detachInline(),
        }
      : null,
    window: windowId
      ? {
          id: windowId,
          close: () => Window.get(windowId)?.close(),
          focus: () => Window.get(windowId)?.focus(),
          attach: async () => attachToInline(pluginId),
        }
      : null,
    setNote: (text: string) => setHeaderNote(pluginId, text),
    setTitleExtra: (node) => setHeaderExtra(pluginId, node),
  };
}
