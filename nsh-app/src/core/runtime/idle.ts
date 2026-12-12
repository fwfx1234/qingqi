// 空闲回收与卸载：5 分钟无操作后真正卸载插件会话（后台服务常驻）。
import { definitionOf } from "../registry";
import { prefs } from "../prefs";
import { clearCachedHostApi } from "../../sdk/host-api";
import { clearPersistent } from "../../ui/state";
import { contextFor } from "./session";
import {
  inlineSession,
  inlineHeights,
  inlineListeners,
  inlineCallbacks,
  inlineOwners,
  headerNotes,
  headerExtras,
  idleTimers,
  activated,
  windows,
  isBackground,
  type Form,
} from "./state";

/**
 * 插件空闲 / 卸载后回收只为这次会话服务的状态。
 * 注册表里的静态定义不动；下次打开会按需重建 host API 与句柄。
 */
export function releasePluginState(pluginId: string): void {
  const owner = inlineOwners.get(pluginId);
  if (owner) {
    inlineListeners.delete(owner);
    inlineOwners.delete(pluginId);
  }
  inlineCallbacks.delete(pluginId);
  for (const [key, timer] of idleTimers) {
    if (!key.startsWith(`${pluginId}:`)) continue;
    clearTimeout(timer);
    idleTimers.delete(key);
  }
  for (const key of [...activated]) {
    if (key.startsWith(`${pluginId}:`)) activated.delete(key);
  }
  headerNotes.update((map) => {
    if (!(pluginId in map)) return map;
    const next = { ...map };
    delete next[pluginId];
    return next;
  });
  headerExtras.update((map) => {
    if (!(pluginId in map)) return map;
    const next = { ...map };
    delete next[pluginId];
    return next;
  });
  inlineHeights.update((map) => {
    if (!(pluginId in map)) return map;
    const next = { ...map };
    delete next[pluginId];
    return next;
  });
  clearCachedHostApi(pluginId);
  clearPersistent(pluginId);
}

/**
 * 内联会话的空闲回收：无后台服务的插件在 5 分钟没有输入后真正卸载。
 * 关闭画布时 `closeInline` 会立刻回收，这里覆盖「画布一直开着但没人用」的情况。
 */
export function scheduleInlineIdle(pluginId: string): void {
  const def = definitionOf(pluginId);
  if (isBackground(def)) return;
  const timeout = def?.manifest.window?.idleTimeoutSecs ?? prefs().windowIdleSecs;
  if (timeout < 0) return;
  const key = `${pluginId}:inline:idle`;
  const previous = idleTimers.get(key);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(() => {
    idleTimers.delete(key);
    if (inlineSession()?.pluginId !== pluginId) return;
    inlineSession.set(null);
    void unloadPluginSession(pluginId);
  }, Math.max(0, timeout) * 1000);
  idleTimers.set(key, timer);
}

export async function deactivateInline(pluginId: string): Promise<void> {
  const def = definitionOf(pluginId);
  const key = `${pluginId}:inline:`;
  if (!activated.has(key)) return;
  activated.delete(key);
  try {
    await def?.deactivate?.(contextFor(pluginId, "inline"));
  } catch {
    // 清理失败也要允许再次打开。
  }
}

/**
 * 卸载一个插件会话：清空闲计时、逐个形态 deactivate、释放宿主 API / 持久信号 / 标题状态。
 * 后台服务插件不参与（采集服务与窗口无关，必须常驻）。
 */
export async function unloadPluginSession(pluginId: string): Promise<void> {
  const def = definitionOf(pluginId);
  if (!def || isBackground(def)) return;
  for (const [key, timer] of idleTimers) {
    if (!key.startsWith(`${pluginId}:`)) continue;
    clearTimeout(timer);
    idleTimers.delete(key);
  }
  await deactivateInline(pluginId);
  for (const key of [...activated]) {
    if (!key.startsWith(`${pluginId}:`)) continue;
    activated.delete(key);
    const [, form, ...rest] = key.split(":");
    try {
      await def.deactivate?.(contextFor(pluginId, (form || "inline") as Form, rest.join(":") || undefined));
    } catch {
      // 单个形态清理失败也要让其余形态和状态继续释放。
    }
  }
  // 卸载过程中用户又打开了同一插件：放弃这次回收，别把新会话的状态清掉。
  if (inlineSession()?.pluginId === pluginId || [...activated].some((key) => key.startsWith(`${pluginId}:`))) return;
  releasePluginState(pluginId);
}

/**
 * 窗口关闭后按空闲时长安排卸载：默认 5 分钟，与内联会话一致。
 * `manifest.window.idleTimeoutSecs` / 全局设置可覆盖；0 = 立即，-1 = 不回收。
 * 期间重新打开同一插件会由 activate 撤销计时，多次开关互相取消。
 */
export function scheduleWindowUnload(pluginId: string, windowId: string): void {
  const def = definitionOf(pluginId);
  if (isBackground(def)) return;
  const timeout = def?.manifest.window?.idleTimeoutSecs ?? prefs().windowIdleSecs;
  if (timeout < 0) return;
  if ([...windows.values()].some((record) => record.pluginId === pluginId)) return;
  if (inlineSession()?.pluginId === pluginId) return;
  const key = `${pluginId}:window:${windowId}`;
  const previous = idleTimers.get(key);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(() => {
    idleTimers.delete(key);
    if (!activated.has(key)) return;
    void unloadPluginSession(pluginId);
  }, Math.max(0, timeout) * 1000);
  idleTimers.set(key, timer);
}
