// 插件窗口管理：开窗、去重、关闭、内联 detach/attach、窗口级空闲回收。
// 窗口视图通过 hostHooks 注入，core 不直接 import 任何 JSX 组件。
import { Window } from "nsh/desktop";
import { Dock } from "qingqi-native";
import type { PluginManifest, WindowLevel } from "../../sdk/types";
import { definitionOf } from "../registry";
import { hostHooks } from "../host";
import { activate, openInline, closeInline } from "./lifecycle";
import { scheduleWindowUnload } from "./idle";
import { inlineSession, windows, windowTick } from "./state";
import { inlineHeightOf } from "./session";

/**
 * 独立插件窗口的「跨 App 全屏」设置。
 * 只有显式声明 `window.overFullscreen: true` 才用 `workspaces: "all"`；
 * 默认 `current`，nsh 会给窗口补 `FullScreenPrimary`，明确退出其他 App 的全屏 Space。
 * 层级与是否跨全屏正交：没写 `level` 的跨全屏窗口至少按 `floating` 处理。
 */
export function windowFullscreenMode(manifest: PluginManifest): {
  overFullscreen: boolean;
  level: WindowLevel;
  workspaces: "current" | "all";
} {
  const windowConfig = manifest.window;
  const overFullscreen = windowConfig?.overFullscreen ?? false;
  return {
    overFullscreen,
    level: windowConfig?.level ?? (overFullscreen ? "floating" : "normal"),
    workspaces: overFullscreen ? "all" : "current",
  };
}

export function openPluginWindow(
  pluginId: string,
  featureId = "open",
  opts?: { width?: number; height?: number; input?: string }
): void {
  const def = definitionOf(pluginId);
  if (!def) return;
  const windowConfig = def.manifest.window;
  const { overFullscreen, level, workspaces } = windowFullscreenMode(def.manifest);
  const multiple = windowConfig?.multiple ?? false;
  const base = `plugin:${pluginId}`;
  if (!multiple) {
    const opened = Window.get(base);
    if (opened) {
      // 复用一个已存在的窗口：更新本次输入，`ctx.input` 的 getter 会读到新值。
      const record = windows.get(base);
      if (record && opts?.input !== undefined) record.input = opts.input;
      // 复用一个已存在的窗口时先补集合行为：它可能是在声明开启前创建的。
      if (overFullscreen) Dock.enableFullscreenJoin();
      // 全屏 App 占前台时先强制激活（nsh focus() 的 activateIgnoringOtherApps 在 macOS 14+ 失效）。
      Dock.activate();
      opened.show();
      opened.focus();
      return;
    }
  }
  const id = multiple ? `${base}:${Date.now()}` : base;
  const size = {
    width: opts?.width ?? windowConfig?.width ?? 1000,
    height: opts?.height ?? windowConfig?.height ?? 700,
  };
  // 先登记再开窗：`Window.open` 会同步渲染插件，`contextFor` 要能立刻读到 input。
  windows.set(id, { id, pluginId, featureId, created: Date.now(), input: opts?.input ?? "" });
  Window.open(() => hostHooks.renderPluginWindow({ pluginId, featureId, windowId: id }), {
    id,
    title: `QingQi · ${def.manifest.name}`,
    // 系统 frame + 隐藏标题栏：拿到原生圆角、原生交通灯和原生毛玻璃材质，
    // 标题栏区域交给 Chrome 里的 <TitleBar> 自己画（对齐旧版）。
    frame: "default",
    titleBar: { style: "hidden", height: 44 },
    transparent: true,
    backdrop: "window",
    shadow: true,
    // level 只管窗口高度；overFullscreen 才决定是否进别人全屏 Space（见 windowFullscreenMode）。
    level,
    workspaces,
    activate: true,
    focusable: true,
    resizable: true,
    closable: true,
    minimizable: true,
    maximizable: true,
    // 独立插件窗口在 Dock / 任务栏显示图标。
    taskbar: true,
    closeOnEscape: true,
    defaultSize: size,
    minSize: {
      width: windowConfig?.minWidth ?? 640,
      height: windowConfig?.minHeight ?? 440,
    },
    defaultPosition: "center",
    restoreBounds: true,
  });
  void activate(pluginId, "window", id);
  windowTick.update((n) => n + 1);
  const ref = Window.get(id);
  ref?.on("close", () => {
    windows.delete(id);
    windowTick.update((n) => n + 1);
    scheduleWindowUnload(pluginId, id);
  });
}

export function closePlugin(pluginId: string): void {
  const sessionInline = inlineSession();
  if (sessionInline?.pluginId === pluginId) closeInline();
  for (const record of [...windows.values()]) {
    if (record.pluginId === pluginId) Window.get(record.id)?.close();
  }
}

export function detachInline(): void {
  const session = inlineSession();
  if (!session) return;
  const def = definitionOf(session.pluginId);
  const height = inlineHeightOf(session.pluginId);
  closeInline();
  openPluginWindow(session.pluginId, session.featureId, {
    width: def?.manifest.window?.width ?? 1000,
    height: def?.manifest.window?.height ?? Math.max(640, height + 360),
    // 把内联输入带进独立窗口：二维码这类没有自己输入框的插件切窗口后仍显示同一段内容。
    input: session.input,
  });
}

export function attachToInline(pluginId: string): void {
  for (const record of [...windows.values()]) {
    if (record.pluginId === pluginId) Window.get(record.id)?.close();
  }
  openInline(pluginId, "open", "");
  Window.get("main")?.show();
  Window.get("main")?.focus();
}

export function openWindows(): { id: string; pluginId: string; name: string }[] {
  windowTick();
  return [...windows.values()].map((record) => ({
    id: record.id,
    pluginId: record.pluginId,
    name: definitionOf(record.pluginId)?.manifest.name ?? record.pluginId,
  }));
}
