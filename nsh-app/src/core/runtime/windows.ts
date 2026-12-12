// 插件窗口管理：开窗、去重、关闭、内联 detach/attach、窗口级空闲回收。
// 窗口视图通过 hostHooks 注入，core 不直接 import 任何 JSX 组件。
import { Window } from "nsh/desktop";
import { Dock } from "qingqi-native";
import { definitionOf } from "../registry";
import { hostHooks } from "../host";
import { activate, openInline, closeInline } from "./lifecycle";
import { scheduleWindowUnload } from "./idle";
import { inlineSession, windows, windowTick } from "./state";
import { inlineHeightOf } from "./session";

export function openPluginWindow(pluginId: string, featureId = "open", opts?: { width?: number; height?: number }): void {
  const def = definitionOf(pluginId);
  if (!def) return;
  const multiple = def.manifest.window?.multiple ?? false;
  const base = `plugin:${pluginId}`;
  if (!multiple) {
    const opened = Window.get(base);
    if (opened) {
      // 全屏 App 占前台时先强制激活（nsh focus() 的 activateIgnoringOtherApps 在 macOS 14+ 失效）。
      Dock.activate();
      opened.show();
      opened.focus();
      return;
    }
  }
  const id = multiple ? `${base}:${Date.now()}` : base;
  const size = {
    width: opts?.width ?? def.manifest.window?.width ?? 1000,
    height: opts?.height ?? def.manifest.window?.height ?? 700,
  };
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
    // 浮层级别按插件声明，默认 normal：普通窗口不覆盖全屏 App。
    level: def.manifest.window?.level ?? "normal",
    workspaces: "all",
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
      width: def.manifest.window?.minWidth ?? 640,
      height: def.manifest.window?.minHeight ?? 440,
    },
    defaultPosition: "center",
    restoreBounds: true,
  });
  windows.set(id, { id, pluginId, featureId, created: Date.now() });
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
