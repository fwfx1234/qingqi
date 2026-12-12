// 启动器与宿主之间的模块级注册表：输入框句柄、全局按键动作、唤起复位。
//
// nsh 没有 useRef，这些跨组件 / 跨模块的单例只能放组件外；
// 与状态机分开后，model.ts 只负责在挂载 effect 里注册与清理。
import type { InputRef } from "nsh";
import type { AppAction } from "./items";

let inputRef: InputRef | null = null;
let appAction: ((action: AppAction) => void) | null = null;
let resetAction: (() => void) | null = null;

/** 记录输入框句柄，供 ⌘K / `/` 聚焦。 */
export function setInputRef(ref: InputRef | null): void {
  inputRef = ref;
}

/** 聚焦启动器输入框。 */
export function focusInputRef(): void {
  inputRef?.focus();
}

/**
 * 注册当前 Launcher 实例的动作；重复挂载时覆盖旧实例。
 * @returns 卸载时清理（只清理仍指向自己的那份，避免覆盖后来者）。
 */
export function registerAppHandlers(
  action: (next: AppAction) => void,
  reset: () => void
): () => void {
  appAction = action;
  resetAction = reset;
  return () => {
    if (appAction === action) appAction = null;
    if (resetAction === reset) resetAction = null;
  };
}

/** 从全局 keymap 转发动作到当前 Launcher。 */
export function dispatchAppAction(action: AppAction): void {
  appAction?.(action);
}

/**
 * 把启动器复位成刚打开的样子（清输入、回第一页、退掉提示与错误）。
 * 主窗口隐藏后再唤起时调用，避免上次的搜索词和高亮行残留。
 */
export function resetLauncherForShow(): void {
  resetAction?.();
}
