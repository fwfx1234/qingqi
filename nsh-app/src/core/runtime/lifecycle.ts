// 插件生命周期编排：activate / openInline / closeInline / invoke 与运行时钩子安装。
import { clearExecutionFailure, reportExecutionFailure } from "../failures";
import { beginOpen, markOpen } from "../perf";
import { recordUse, commandId } from "../usage";
import { definitionOf } from "../registry";
import { hostHooks } from "../host";
import { contextFor, inlineHeightOf, formOf, setInlineHeight } from "./session";
import { openPluginWindow, closePlugin, detachInline, attachToInline } from "./windows";
import { scheduleInlineIdle, unloadPluginSession } from "./idle";
import { inlineSession, idleTimers, activated, setHeaderNote, setHeaderExtra, type Form } from "./state";

async function activate(pluginId: string, form: Form, windowId?: string) {
  const def = definitionOf(pluginId);
  if (!def) return;
  // 重新打开同一插件时撤销上一轮空闲回收，避免旧定时器到点误清新会话。
  for (const [key, timer] of idleTimers) {
    if (!key.startsWith(`${pluginId}:`)) continue;
    clearTimeout(timer);
    idleTimers.delete(key);
  }
  const key = `${pluginId}:${form}:${windowId ?? ""}`;
  if (activated.has(key)) return;
  activated.add(key);
  try {
    await def.activate?.(contextFor(pluginId, form, windowId));
  } catch (error) {
    hostHooks.log(`activate ${pluginId} failed: ${String(error)}`);
  }
}

export function openInline(pluginId: string, featureId = "open", input = ""): void {
  const def = definitionOf(pluginId);
  if (!def) return;
  if ((def.manifest.form ?? "inline") === "window") {
    openPluginWindow(pluginId, featureId);
    return;
  }
  const existing = inlineSession();
  if (existing) {
    // 切换插件时旧插件立即卸载：释放 插件引擎 / 宿主 API / 持久状态。
    void unloadPluginSession(existing.pluginId);
  }
  inlineSession.set({ pluginId, featureId, input });
  markOpen(pluginId, "session");
  void activate(pluginId, "inline");
  scheduleInlineIdle(pluginId);
}

export function closeInline(): void {
  const session = inlineSession();
  if (!session) return;
  inlineSession.set(null);
  // 画布一关就回收：不必等 5 分钟，原生插件引擎 与跨形态状态都在此释放。
  void unloadPluginSession(session.pluginId);
}

export function invoke(pluginId: string, featureId = "open", input = "", mode?: "inline" | "window"): void {
  const def = definitionOf(pluginId);
  if (!def) {
    reportExecutionFailure(pluginId, new Error("插件未安装或已卸载"), () => invoke(pluginId, featureId, input, mode));
    return;
  }
  const retry = () => invoke(pluginId, featureId, input, mode);
  try {
    // 性能埋点起点：只跟踪会真正渲染插件视图的形态（background 没有首帧，跳过）。
    const maybeForm = (def.manifest.form ?? "inline") as Form;
    if (maybeForm !== "background") beginOpen(pluginId, featureId);
    const form = maybeForm;
    if (form === "background") {
      const pending = def.activate?.(contextFor(pluginId, "background"));
      if (pending && typeof (pending as Promise<void>).catch === "function") {
        void (pending as Promise<void>).catch((error: unknown) => {
          reportExecutionFailure(def.manifest.name, error, retry);
        });
      }
      return;
    }
    if (form === "window" || mode === "window") openPluginWindow(pluginId, featureId, { input });
    else openInline(pluginId, featureId, input);
    recordUseFor(pluginId, featureId);
    clearExecutionFailure();
  } catch (error) {
    // 打开失败：关掉可能已建好的画布，回到列表并展开错误条。
    closeInline();
    reportExecutionFailure(def.manifest.name, error, retry);
  }
}

function recordUseFor(pluginId: string, featureId: string) {
  // 使用度已独立到 usage.ts，与 catalog 无环，可直接静态调用。
  recordUse(commandId(pluginId, featureId));
}

export function installRuntimeHooks(): void {
  hostHooks.invoke = async (pluginId, featureId, input) => invoke(pluginId, featureId, input ?? "");
  hostHooks.openWindow = (pluginId, opts) => openPluginWindow(pluginId, "open", opts);
  hostHooks.attach = (pluginId) => attachToInline(pluginId);
  hostHooks.closePlugin = (pluginId) => closePlugin(pluginId);
  hostHooks.setInlineHeight = (pluginId, height) => setInlineHeight(pluginId, height);
  hostHooks.inlineHeight = (pluginId) => inlineHeightOf(pluginId);
  hostHooks.setHeaderNote = (pluginId, text) => setHeaderNote(pluginId, text);
  hostHooks.formOf = (pluginId) => formOf(pluginId) as ReturnType<typeof hostHooks.formOf>;
  hostHooks.log = (line) => console.log(`[qingqi] ${line}`);
}

// activate 供 windows 模块调用；通过桶文件导出保持内部可达。
export { activate };
