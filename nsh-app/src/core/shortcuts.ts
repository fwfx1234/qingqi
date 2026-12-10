// 全局快捷键注册：偏好键被系统 / 其它应用占用时自动退到备选键，并把真实生效状态暴露给设置页。
// nsh 的 GlobalShortcut.register 返回 Promise<boolean>；并发注册同一个键会被判成「被占用」，
// 所以这里串行注册、按签名去重，并且只在键组合真的变化时重新注册。
import { signal } from "nsh";
import { GlobalShortcut } from "nsh/desktop";

/** 一个全局热键的当前状态。 */
export interface ShortcutStatus {
  /** 用途：启动器 / 剪贴板。 */
  action: "launcher" | "clipboard";
  /** 用户在偏好里设置的键。 */
  preferred: string;
  /** 真正在系统里注册成功的键；全部失败时为 null。 */
  active: string | null;
}

/** 当前全局热键的注册结果，设置页直接展示。 */
export const shortcutStatus = signal<ShortcutStatus[]>([]);

/** 偏好键被占用时的备选键，按优先级排列。 */
const FALLBACKS: Record<ShortcutStatus["action"], string[]> = {
  launcher: ["alt+space", "ctrl+alt+space", "mod+shift+space"],
  clipboard: ["alt+v", "ctrl+alt+v", "mod+shift+v"],
};

let signature = "";
let generation = 0;
const owned = new Map<ShortcutStatus["action"], string>();

/**
 * 依次尝试一个键及其备选键，直到系统接受。
 * @param candidates 按优先级排列的键组合。
 * @param onPress 按下时执行的动作。
 * @param isCurrent 注册完成时判断是否仍是本轮请求，防止旧结果覆盖新偏好。
 * @returns 注册成功的键，全部失败返回 null。
 */
async function registerFirstFree(
  candidates: string[],
  onPress: () => void,
  isCurrent: () => boolean
): Promise<string | null> {
  for (const keystroke of candidates) {
    if (!isCurrent()) return null;
    let ok = false;
    try {
      ok = await GlobalShortcut.register(keystroke, onPress);
    } catch (error) {
      console.warn(`[qingqi] 注册 ${keystroke} 失败: ${String(error)}`);
    }
    if (!isCurrent()) return null;
    if (ok) return keystroke;
  }
  return null;
}

/**
 * 让系统全局热键与当前偏好保持一致。重复调用同一个签名不会重新注册。
 * @param launcherKey 用户设置的启动器热键。
 * @param clipboardKey 用户设置的剪贴板热键。
 * @param onLauncher 启动器热键按下时的动作。
 * @param onClipboard 剪贴板热键按下时的动作。
 */
export function syncGlobalShortcuts(
  launcherKey: string,
  clipboardKey: string,
  onLauncher: () => void,
  onClipboard: () => void
): void {
  const next = `${launcherKey}|${clipboardKey}`;
  if (next === signature) return;
  signature = next;
  const current = ++generation;
  const isCurrent = () => current === generation;

  for (const [action, key] of [...owned]) {
    if (key !== launcherKey && key !== clipboardKey) {
      GlobalShortcut.unregister(key);
      owned.delete(action);
    }
  }

  const candidates = (action: ShortcutStatus["action"], preferred: string): string[] => [
    ...new Set([preferred, ...FALLBACKS[action]]),
  ];
  shortcutStatus.set([
    { action: "launcher", preferred: launcherKey, active: null },
    { action: "clipboard", preferred: clipboardKey, active: null },
  ]);

  // 串行注册：两个并发的 register 会互相判成「已被占用」。
  void (async () => {
    const launcherActive = await registerFirstFree(candidates("launcher", launcherKey), onLauncher, isCurrent);
    if (!isCurrent()) return;
    if (launcherActive) owned.set("launcher", launcherActive);
    shortcutStatus.update((list) =>
      list.map((item) => (item.action === "launcher" ? { ...item, active: launcherActive } : item))
    );

    const clipboardKeys = candidates("clipboard", clipboardKey).filter((key) => key !== launcherActive);
    const clipboardActive = clipboardKeys.length
      ? await registerFirstFree(clipboardKeys, onClipboard, isCurrent)
      : null;
    if (!isCurrent()) return;
    if (clipboardActive) owned.set("clipboard", clipboardActive);
    shortcutStatus.update((list) =>
      list.map((item) => (item.action === "clipboard" ? { ...item, active: clipboardActive } : item))
    );
    if (launcherActive !== launcherKey) {
      console.warn(`[qingqi] 启动器热键 ${launcherKey} 被占用，已改用 ${launcherActive ?? "（未注册）"}`);
    }
    if (clipboardActive !== clipboardKey) {
      console.warn(`[qingqi] 剪贴板热键 ${clipboardKey} 被占用，已改用 ${clipboardActive ?? "（未注册）"}`);
    }
  })();
}
