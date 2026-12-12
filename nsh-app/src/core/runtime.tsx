// 插件运行时桶文件：会话、窗口、空闲回收、后台服务、快照各自成模块，
// 这里统一导出，保持外部调用方（App / Launcher / host / builtin）的导入路径不变。
// 注意：插件视图 InlinePluginView 已移到 src/host/InlinePluginView.tsx，
// core 不再 import 任何 JSX 组件，UI 层可整体替换。
export {
  type Form,
  type InlineSession,
  inlineSession,
  inlineHeights,
  windowTick,
  headerNotes,
  setHeaderNote,
  headerExtras,
  setHeaderExtra,
  type BackgroundServiceStatus,
  backgroundServices,
} from "./runtime/state";
export { releasePluginState, deactivateInline, unloadPluginSession } from "./runtime/idle";
export {
  hostApiFor,
  formOf,
  inlineHeightOf,
  setInlineHeight,
  onInlineInput,
  setInlineInput,
  contextFor,
} from "./runtime/session";
export { openPluginWindow, closePlugin, detachInline, attachToInline, openWindows } from "./runtime/windows";
export { openInline, closeInline, invoke, installRuntimeHooks } from "./runtime/lifecycle";
export { saveSnapshots, restoreSnapshots } from "./runtime/snapshots";
export { syncBackgroundServices, stopBackgroundServices } from "./runtime/background";
