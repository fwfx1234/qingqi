// 插件运行时的共享状态：会话信号、窗口表、空闲计时、输入转发器与后台服务状态。
// 单独成层供 session / windows / idle / background 等模块引用，避免各自持有造成状态分叉。
import { signal } from "nsh";
import type { JSX } from "nsh";
import type { PluginDefinition } from "../../sdk/types";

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
/** 插件放进标题栏右侧的动作（`＋ 新建` / `删除`）。与状态摘要并列显示，动作在前。 */
export const headerExtras = signal<Record<string, JSX.Element | null>>({});

export function setHeaderNote(pluginId: string, text: string): void {
  // 不读 headerNotes：本函数常在 effect 里调用，读了就会自读自写成环
  headerNotes.update((map) => (map[pluginId] === text ? map : { ...map, [pluginId]: text }));
}

export function setHeaderExtra(pluginId: string, node: JSX.Element | null): void {
  headerExtras.update((map) => (map[pluginId] === node ? map : { ...map, [pluginId]: node }));
}

export interface WindowRecord {
  id: string;
  pluginId: string;
  featureId: string;
  created: number;
  /** 打开窗口时带的输入正文（如内联 detach），窗口插件可用 `ctx.input` 读取。 */
  input?: string;
}

export const windows = new Map<string, WindowRecord>();
export const idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
export const activated = new Set<string>();
export const inlineListeners = new Set<(pluginId: string, text: string) => void>();
/** 插件的 onInput 回调：每个插件一个转发器，避免每次视图重挂载都泄漏一个闭包。 */
export const inlineCallbacks = new Map<string, Set<(text: string) => void>>();
export const inlineOwners = new Map<string, (pluginId: string, text: string) => void>();
/** 插件的 onSubmit 回调：启动器输入框按 ↵ 时通知当前内联插件提交载荷。 */
export const inlineSubmitCallbacks = new Map<string, Set<() => void>>();

/** 后台服务插件常驻，窗口 / 内联关闭不参与回收。 */
export function isBackground(def: PluginDefinition | undefined): boolean {
  return def?.manifest.background === true || def?.manifest.form === "background";
}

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
export const backgroundStarted = new Set<string>();
/** 保存启动时的定义：运行期插件可能被卸载，退出时仍能找到正确的清理钩子。 */
export const backgroundDefs = new Map<string, PluginDefinition>();
export const backgroundErrors = new Map<string, string>();
