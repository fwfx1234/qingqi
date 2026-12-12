// 常驻后台服务：manifest.background 的插件在宿主启动时激活一次，与窗口 / 内联会话解耦。
import type { PluginDefinition } from "../../sdk/types";
import { definitionOf } from "../registry";
import { hostHooks } from "../host";
import { isPluginEnabled } from "../prefs";
import { contextFor } from "./session";
import {
  backgroundServices,
  backgroundStarted,
  backgroundDefs,
  backgroundErrors,
} from "./state";

function reportBackgroundError(pluginId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  backgroundErrors.set(pluginId, message);
  hostHooks.log(`background ${pluginId} failed: ${message}`);
}

function backgroundContext(pluginId: string) {
  return contextFor(pluginId, "background");
}

function publishBackgroundServices(defs: PluginDefinition[]): void {
  const status = [];
  for (const def of defs) {
    const wants = def.manifest.background === true || def.manifest.form === "background";
    if (!wants || !isPluginEnabled(def.id)) continue;
    status.push({
      pluginId: def.id,
      name: def.manifest.name,
      running: backgroundStarted.has(def.id),
      error: backgroundErrors.get(def.id),
    });
  }
  backgroundServices.set(status);
}

/**
 * 让后台服务集合与当前插件目录 / 启用状态保持一致。
 * 幂等：已启动的插件不会重复激活；被禁用或卸载的插件会被清理。
 * @param defs 当前插件定义全集（构建期 + 运行期）。
 */
export function syncBackgroundServices(defs: PluginDefinition[]): void {
  const wanted = new Set<string>();
  for (const def of defs) {
    const wants = def.manifest.background === true || def.manifest.form === "background";
    if (!wants || !isPluginEnabled(def.id)) continue;
    wanted.add(def.id);
    if (backgroundStarted.has(def.id)) continue;
    backgroundStarted.add(def.id);
    backgroundDefs.set(def.id, def);
    backgroundErrors.delete(def.id);
    const ctx = backgroundContext(def.id);
    try {
      const pending = def.startBackground?.(ctx) ?? def.activate?.(ctx);
      if (pending instanceof Promise) void pending.catch((error) => reportBackgroundError(def.id, error));
    } catch (error) {
      reportBackgroundError(def.id, error);
    }
  }
  for (const id of [...backgroundStarted]) {
    if (wanted.has(id)) continue;
    backgroundStarted.delete(id);
    const def = backgroundDefs.get(id) ?? definitionOf(id);
    backgroundDefs.delete(id);
    const ctx = backgroundContext(id);
    try {
      const pending = def?.stopBackground?.(ctx) ?? def?.deactivate?.(ctx);
      if (pending instanceof Promise) void pending.catch((error) => reportBackgroundError(id, error));
    } catch (error) {
      reportBackgroundError(id, error);
    }
  }
  publishBackgroundServices(defs);
}

/** 退出宿主前停止所有后台服务；单个插件失败不阻塞其余插件与退出流程。 */
export function stopBackgroundServices(): void {
  for (const id of [...backgroundStarted]) {
    backgroundStarted.delete(id);
    const def = backgroundDefs.get(id) ?? definitionOf(id);
    backgroundDefs.delete(id);
    const ctx = backgroundContext(id);
    try {
      const pending = def?.stopBackground?.(ctx) ?? def?.deactivate?.(ctx);
      if (pending instanceof Promise) void pending.catch((error) => reportBackgroundError(id, error));
    } catch (error) {
      reportBackgroundError(id, error);
    }
  }
  backgroundServices.set([]);
}
