// 宿主钩子：宿主 API 把无法直接实现的动作（开窗、命令注册、设置、托盘）转交给基座。
// 用注入而不是直接 import，避免「宿主 API ← 插件 ← 注册表 ← 宿主 API」的循环依赖。
import type { JSX } from "nsh";
import type { CommandDescriptor, FeatureDescriptor } from "../sdk/types";

/** 独立窗口里渲染插件内容的入参。 */
export interface PluginWindowRenderProps {
  pluginId: string;
  featureId: string;
  windowId: string;
}

export interface HostHooks {
  invoke(pluginId: string, featureId: string, input?: string, payload?: unknown): Promise<void>;
  descriptors(): CommandDescriptor[];
  registerFeatures(pluginId: string, features: FeatureDescriptor[]): () => void;
  openWindow(pluginId: string, opts?: { width?: number; height?: number }): void;
  /** 渲染独立窗口里的插件视图（由宿主层注入，core 不直接依赖 UI 组件）。 */
  renderPluginWindow(props: PluginWindowRenderProps): JSX.Element;
  attach(pluginId: string): void;
  closePlugin(pluginId: string): void;
  setInlineHeight(pluginId: string, height: number): void;
  inlineHeight(pluginId: string): number;
  setHeaderNote(pluginId: string, text: string): void;
  formOf(pluginId: string): "inline" | "window" | "background" | "none";
  getSetting<T = unknown>(key: string): T;
  setSetting(key: string, value: unknown): void;
  allSettings(): Record<string, unknown>;
  watchSettings(cb: (next: Record<string, unknown>) => void): () => void;
  contributeTray(id: string, item: { label: string; onSelect: () => void }): () => void;
  log(line: string): void;
}

function unsupported(name: string): never {
  throw Object.assign(new Error(`${name} is only available inside the qingqi host`), {
    code: "E_UNSUPPORTED",
    retryable: false,
  });
}

export const hostHooks: HostHooks = {
  invoke: async () => unsupported("commands.invoke"),
  descriptors: () => [],
  registerFeatures: () => () => {},
  openWindow: () => unsupported("window.detach"),
  renderPluginWindow: () => unsupported("renderPluginWindow"),
  attach: () => unsupported("window.attach"),
  closePlugin: () => {},
  setInlineHeight: () => {},
  inlineHeight: () => 320,
  setHeaderNote: () => {},
  formOf: () => "none",
  getSetting: <T = unknown,>() => undefined as T,
  setSetting: () => {},
  allSettings: () => ({}),
  watchSettings: () => () => {},
  contributeTray: () => () => {},
  log: () => {},
};

export function installHostHooks(hooks: Partial<HostHooks>): void {
  Object.assign(hostHooks, hooks);
}
