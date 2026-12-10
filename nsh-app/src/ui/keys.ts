// 快捷键归一化。
//
// nsh 的 `KeyEvent` 给的是「逻辑键 + 修饰键」两半，插件里判断快捷键时
// 需要把它们压成一个稳定字符串再比较。这里定义全项目唯一的拼法：
// `mod+shift+c`、`mod+enter`、`escape`。`mod` 在 macOS 上是 ⌘，其他平台是 Ctrl，
// 与设计稿里 `⌘C` / `Ctrl+C` 的双平台写法一一对应。
import { platform } from "nsh";
import type { KeyEvent } from "nsh";

/** 单个按键事件里与快捷键判断相关的部分。 */
type Chord = Pick<KeyEvent, "key" | "modifiers">;

/** 平台的主修饰键文案：macOS 显示 `⌘`，其他平台显示 `Ctrl+`。 */
export const MOD_LABEL = platform.os === "macos" ? "⌘" : "Ctrl+";

/** 平台的 Shift 文案：macOS 用 `⇧`，其他平台用 `Shift+`。 */
const SHIFT_LABEL = platform.os === "macos" ? "⇧" : "Shift+";

/**
 * 把按键事件压成 `mod+shift+c` 形式的字符串。
 *
 * 字母键统一小写；命名键（`Enter` / `Escape`）统一小写并保留单词边界（`arrowleft`）。
 *
 * @param event 键盘事件的 `key` 与 `modifiers`。
 * @returns 归一化后的组合键字符串，例如 `"mod+shift+c"`。
 * @example
 * ```ts
 * if (chordOf(e) === "mod+enter") generate();
 * ```
 */
export function chordOf(event: Chord): string {
  const parts: string[] = [];
  if (event.modifiers.platform) parts.push("mod");
  if (event.modifiers.control && platform.os === "macos") parts.push("ctrl");
  if (event.modifiers.alt) parts.push("alt");
  if (event.modifiers.shift) parts.push("shift");
  parts.push(event.key.toLowerCase());
  return parts.join("+");
}

/**
 * 按平台渲染快捷键文案。
 *
 * @param keys 以 `mod` / `shift` 开头的组合，例如 `"mod+shift+c"` 或 `"mod+enter"`。
 * @returns 双平台写法，例如 macOS 的 `⇧⌘C`、Windows 的 `Ctrl+Shift+C`。
 * @example
 * ```tsx
 * <Btn label={`${hintOf("mod+c")} 复制`} />
 * ```
 */
export function hintOf(keys: string): string {
  const parts = keys.toLowerCase().split("+");
  const key = parts.pop() ?? "";
  const mod = parts.includes("mod");
  const shift = parts.includes("shift");
  const alt = parts.includes("alt");
  const name = key === "enter" ? "↵" : key === "escape" ? "esc" : key.toUpperCase();
  if (platform.os === "macos") {
    return `${shift ? SHIFT_LABEL : ""}${alt ? "⌥" : ""}${mod ? MOD_LABEL : ""}${name}`;
  }
  const prefix = [mod ? "Ctrl" : "", shift ? "Shift" : "", alt ? "Alt" : ""].filter(Boolean).join("+");
  return prefix ? `${prefix}+${name}` : name;
}
