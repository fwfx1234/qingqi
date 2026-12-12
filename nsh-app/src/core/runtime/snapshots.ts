// 会话快照：退出前保存插件状态，启动时恢复（含 full 级别的窗口重建）。
import { Window } from "nsh/desktop";
import type { PluginSnapshot } from "../../sdk/types";
import { DEFINITIONS } from "../registry";
import { store } from "../store";
import { contextFor, formOf } from "./session";
import { openPluginWindow } from "./windows";

export async function saveSnapshots(): Promise<void> {
  for (const def of DEFINITIONS) {
    const level = def.manifest.restore ?? "windows";
    if (level === "none" || !def.snapshot) continue;
    try {
      const snapshot = await def.snapshot(contextFor(def.id, formOf(def.id) === "inline" ? "inline" : "window"));
      await store.set("com.qingqi.host", `session.${def.id}`, snapshot);
    } catch {
      // 单个插件快照失败不阻塞退出。
    }
  }
}

export async function restoreSnapshots(): Promise<void> {
  for (const def of DEFINITIONS) {
    const level = def.manifest.restore ?? "windows";
    if (level === "none" || !def.restore) continue;
    try {
      const snapshot = await store.get<PluginSnapshot>("com.qingqi.host", `session.${def.id}`);
      if (!snapshot) continue;
      await def.restore(contextFor(def.id, formOf(def.id) === "inline" ? "inline" : "window"), snapshot);
      if (level === "full") {
        for (const entry of snapshot.windows ?? []) {
          if (!Window.get(entry.id)) {
            openPluginWindow(def.id);
          }
        }
      }
    } catch {
      // 恢复失败降级为冷启动。
    }
  }
}
