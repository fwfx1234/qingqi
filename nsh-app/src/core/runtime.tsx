// 插件运行时：会话、窗口、内联画布、空闲回收、快照恢复。
// 平台文档 §7.4 的落地实现，所有形态都走这一套状态机。
import { View, signal } from "nsh";
import type { JSX } from "nsh";
import { Window } from "nsh/desktop";
import { Dock } from "qingqi-native";
import type { PluginContext, PluginDefinition, PluginSnapshot } from "../sdk/types";
import { createHostApi } from "../sdk/host-api";
import { definitionOf, DEFINITIONS } from "./registry";
import { hostHooks } from "./host";
import { isPluginEnabled, prefs } from "./prefs";
import { store } from "./store";
import { bus } from "./bus";
import { PluginWindow } from "../host/PluginWindow";
import { TemplateView } from "../host/TemplateView";
import { clearExecutionFailure, reportExecutionFailure } from "./failures";
import { clearPersistent } from "../ui/state";

export type Form = "inline" | "window" | "background";

export interface InlineSession {
  pluginId: string;
  featureId: string;
  input: string;
}

export const inlineSession = signal<InlineSession | null>(null);
export const inlineHeights = signal<Record<string, number>>({});
export const windowTick = signal(0);
/** 插件在窗口标题栏右侧写的状态，如「2 块屏幕 · macOS 15.2」。 */
export const headerNotes = signal<Record<string, string>>({});

export function setHeaderNote(pluginId: string, text: string): void {
  // 不读 headerNotes：本函数常在 effect 里调用，读了就会自读自写成环
  headerNotes.update((map) => (map[pluginId] === text ? map : { ...map, [pluginId]: text }));
}

/** 插件放进标题栏右侧的动作（`＋ 新建` / `删除`）。与状态摘要并列显示，动作在前。 */
export const headerExtras = signal<Record<string, JSX.Element | null>>({});

export function setHeaderExtra(pluginId: string, node: JSX.Element | null): void {
  headerExtras.update((map) => (map[pluginId] === node ? map : { ...map, [pluginId]: node }));
}

interface WindowRecord {
  id: string;
  pluginId: string;
  featureId: string;
  created: number;
}

const windows = new Map<string, WindowRecord>();
const idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
const activated = new Set<string>();
const hostApis = new Map<string, ReturnType<typeof createHostApi>>();
const inlineListeners = new Set<(pluginId: string, text: string) => void>();
/** 插件的 onInput 回调：每个插件一个转发器，避免每次视图重挂载都泄漏一个闭包。 */
const inlineCallbacks = new Map<string, Set<(text: string) => void>>();
const inlineOwners = new Map<string, (pluginId: string, text: string) => void>();

export function hostApiFor(pluginId: string) {
  let hostApi = hostApis.get(pluginId);
  if (!hostApi) {
    hostApi = createHostApi(pluginId);
    hostApis.set(pluginId, hostApi);
  }
  return hostApi;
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
  hostApis.delete(pluginId);
  clearPersistent(pluginId);
}

export function setInlineInput(text: string): void {
  const session = inlineSession();
  if (!session) return;
  inlineSession.set({ ...session, input: text });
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
    input: inlineSession()?.input ?? "",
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
    setTitleExtra: (node: JSX.Element | null) => setHeaderExtra(pluginId, node),
  };
}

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
    // 切换插件时先给旧插件一次清理机会。
    void deactivateInline(existing.pluginId);
  }
  inlineSession.set({ pluginId, featureId, input });
  void activate(pluginId, "inline");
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

export function closeInline(): void {
  const session = inlineSession();
  if (session) void deactivateInline(session.pluginId);
  inlineSession.set(null);
}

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
  Window.open(() => <PluginWindow pluginId={pluginId} featureId={featureId} windowId={id} />, {
    id,
    title: `青柒 · ${def.manifest.name}`,
    // 系统 frame + 隐藏标题栏：拿到原生圆角、原生交通灯和原生毛玻璃材质，
    // 标题栏区域交给 Chrome 里的 <TitleBar> 自己画（对齐 gpui 版）。
    frame: "default",
    titleBar: { style: "hidden", height: 44 },
    transparent: true,
    backdrop: "window",
    shadow: true,
    // 插件窗口同样要能从任意 Space 唤起并拿到键盘焦点；
    // 层级与启动器一致（aboveDock），否则全屏 App 上会被压在下面。
    level: "aboveDock",
    workspaces: "all",
    activate: true,
    focusable: true,
    resizable: true,
    closable: true,
    minimizable: true,
    maximizable: true,
    // 独立插件窗口在 Dock / 任务栏显示图标（GPUI 版用 dock agent 实现，
    // TSX 层用 taskbar 属性让窗口归入主 app 的 Dock 图标下）。
    taskbar: true,
    // Esc 关闭独立窗口：keymap 全局绑定负责焦点分发，这里是系统级兜底。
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
    scheduleIdleDeactivate(pluginId, id);
  });
}

function scheduleIdleDeactivate(pluginId: string, windowId: string): void {
  const def = definitionOf(pluginId);
  const timeout = def?.manifest.window?.idleTimeoutSecs ?? prefs().windowIdleSecs;
  if (timeout < 0) return;
  const remaining = [...windows.values()].some((record) => record.pluginId === pluginId);
  if (remaining) return;
  const key = `${pluginId}:window:${windowId}`;
  const previous = idleTimers.get(key);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(
    () => {
      idleTimers.delete(key);
      if (!activated.has(key)) return;
      activated.delete(key);
      void def?.deactivate?.(contextFor(pluginId, "window", windowId));
      // 5 分钟未使用：后台服务插件常驻，其余插件连会话状态一起释放。
      const background = def?.manifest.background === true || def?.manifest.form === "background";
      if (!background && inlineSession()?.pluginId !== pluginId) releasePluginState(pluginId);
    },
    Math.max(0, timeout) * 1000
  );
  idleTimers.set(key, timer);
}

export function closePlugin(pluginId: string): void {
  const session = inlineSession();
  if (session?.pluginId === pluginId) closeInline();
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

export function invoke(pluginId: string, featureId = "open", input = "", mode?: "inline" | "window"): void {
  const def = definitionOf(pluginId);
  // 插件被卸载 / 未注册：不留白屏，直接进错误态（设计稿 19）。
  if (!def) {
    reportExecutionFailure(pluginId, new Error("插件未安装或已卸载"), () => invoke(pluginId, featureId, input, mode));
    return;
  }
  const retry = () => invoke(pluginId, featureId, input, mode);
  try {
    const form = (def.manifest.form ?? "inline") as Form;
    if (form === "background") {
      const pending = def.activate?.(contextFor(pluginId, "background"));
      if (pending && typeof (pending as Promise<void>).catch === "function") {
        void (pending as Promise<void>).catch((error: unknown) => {
          reportExecutionFailure(def.manifest.name, error, retry);
        });
      }
      return;
    }
    if (form === "window" || mode === "window") openPluginWindow(pluginId, featureId);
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
  // 延迟 import 避免 catalog ↔ runtime 循环。
  import("./catalog").then(({ recordUse, commandId }) => recordUse(commandId(pluginId, featureId))).catch(() => {});
}

export function openWindows(): { id: string; pluginId: string; name: string }[] {
  windowTick();
  return [...windows.values()].map((record) => ({
    id: record.id,
    pluginId: record.pluginId,
    name: definitionOf(record.pluginId)?.manifest.name ?? record.pluginId,
  }));
}

/* ------------------------------ session 快照 ------------------------------ */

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

/* --------------------------- 常驻后台服务 ------------------------------- */
// 对齐 GPUI 版 PluginManager::start_background：manifest.background 的插件
// 在宿主启动时激活一次，与窗口 / 内联会话的生命周期完全解耦。
// 例如剪贴板插件的窗口没打开，采集服务也一直在跑。

/** 一个后台插件的运行状态，供设置 / 诊断页展示。 */
export interface BackgroundServiceStatus {
  /** 插件 id。 */
  pluginId: string;
  /** 插件显示名。 */
  name: string;
  /** 是否正在运行。 */
  running: boolean;
  /** 最近一次启动 / 清理失败原因；成功时为空。 */
  error?: string;
}

/** 当前所有声明了后台服务的插件状态。 */
export const backgroundServices = signal<BackgroundServiceStatus[]>([]);
const backgroundStarted = new Set<string>();
/** 保存启动时的定义：运行期插件可能被卸载，退出时仍能找到正确的清理钩子。 */
const backgroundDefs = new Map<string, PluginDefinition>();
const backgroundErrors = new Map<string, string>();

function reportBackgroundError(pluginId: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  backgroundErrors.set(pluginId, message);
  hostHooks.log(`background ${pluginId} failed: ${message}`);
}

function backgroundContext(pluginId: string): PluginContext {
  return contextFor(pluginId, "background");
}

function publishBackgroundServices(defs: PluginDefinition[]): void {
  const status: BackgroundServiceStatus[] = [];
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

/* -------------------------------- host 钩子 ------------------------------- */

export function installRuntimeHooks(): void {
  hostHooks.invoke = async (pluginId, featureId, input) => invoke(pluginId, featureId, input ?? "");
  hostHooks.openWindow = (pluginId, opts) => {
    openPluginWindow(pluginId, "open", opts);
  };
  hostHooks.attach = (pluginId) => attachToInline(pluginId);
  hostHooks.closePlugin = (pluginId) => closePlugin(pluginId);
  hostHooks.setInlineHeight = (pluginId, height) => setInlineHeight(pluginId, height);
  hostHooks.inlineHeight = (pluginId) => inlineHeightOf(pluginId);
  hostHooks.setHeaderNote = (pluginId, text) => setHeaderNote(pluginId, text);
  hostHooks.formOf = (pluginId) => formOf(pluginId);
  hostHooks.log = (line) => console.log(`[qingqi] ${line}`);
}

/** 内联画布里的插件视图。 */
export function InlinePluginView(props: { session: InlineSession }) {
  const def = definitionOf(props.session.pluginId);
  if (!def || !isPluginEnabled(def.id)) return null;
  if (def.manifest.type === "template") {
    const handler = def.template?.[props.session.featureId] ?? Object.values(def.template ?? {})[0];
    if (!handler) return null;
    return (
      <TemplateView
        handler={handler}
        action={{ code: props.session.featureId, type: "text", payload: props.session.input }}
        input={props.session.input}
      />
    );
  }
  if (!def.render) return null;
  const ctx = contextFor(def.id, "inline");
  // 插件渲染抛错不能连累启动器：收起画布、回到列表并展示错误条（设计稿 19）。
  try {
    const rendered = def.render(ctx);
    if (rendered instanceof Promise) {
      return <View class="flex-1" />;
    }
    return rendered as never;
  } catch (error) {
    // 渲染过程中不写信号：延到下一轮再收画布 + 报错。
    const featureId = props.session.featureId || "open";
    const input = props.session.input;
    setTimeout(() => {
      closeInline();
      reportExecutionFailure(def.manifest.name, error, () => invoke(def.id, featureId, input));
    }, 0);
    return <View class="flex-1" />;
  }
}
