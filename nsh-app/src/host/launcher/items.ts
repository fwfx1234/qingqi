// 启动器列表的数据模型与纯函数：行类型、尺寸常量、命令 → 行、前缀剥离。
//
// 与状态机分开：这里不持有 signal / effect，可被视图与模型共同引用。
import { buildContext, type LauncherCommand } from "../../core/catalog";

/** 列表行：命令（插件 / 应用）或联网搜索兜底。 */
export type Item =
  | { kind: "launcher"; id: string; title: string; hint: string; command: LauncherCommand }
  | { kind: "web"; id: string; title: string; hint: string; query: string };

/** 应用级键盘动作：keymap 绑定后经 `dispatchAppAction` 转发到当前 Launcher 实例。 */
export type AppAction =
  | "escape"
  | "palette"
  | "settings"
  | "refresh"
  | "focus"
  | "copyError"
  | "openLogs"
  | "up"
  | "down"
  | "activate"
  | "activateWindow"
  | "detach";

/** 每页渲染行数：滚动到底追加一页，直到全部显示（虚拟列表只挂载视口附近的行）。 */
export const PAGE_SIZE = 20;
/** 行的实际高度（行内 `h-[60px]`）。 */
export const ROW_SIZE = 60;
/** 行间距（列表 `contentClass` 的 `gap-1`）。 */
export const ROW_GAP = 4;
/** 列表内容区上下内边距（`contentClass` 的 `py-2.5`，上下各 10px）。 */
export const LIST_PADDING_Y = 10;
/** 启动器结果图标边长：18px 在 60px 行高里偏小，放大到 28px 才与标题层级相称。 */
export const ICON_SIZE = 28;
/** 旧版 `polish_default_results`：默认页非首行的副标题前缀。 */
export const FREQUENT_PREFIX = "常用 · ";
/** 空输入时状态区的提示语（与旧版初始 message 一致）。 */
export const IDLE_HINT = "搜索功能或打开应用…";
/** 轻提示停留时长：状态条不是日志，过一会儿自己退场。 */
export const NOTICE_MS = 4000;

/** 命令转列表行：应用副标题给路径（旧版用 bundle id 参与打分，展示仍给路径）。 */
export function itemFor(command: LauncherCommand): Item {
  const hint = command.kind === "app" ? `应用 · ${command.path ?? ""}` : command.subtitle;
  return { kind: "launcher", id: command.id, title: command.title, hint, command };
}

/** 没有命中时的一行兜底：回车交给默认浏览器。 */
export function webRow(text: string): Item {
  return {
    kind: "web",
    id: "web-search",
    title: `联网搜索 “${text}”`,
    hint: "在默认浏览器中搜索",
    query: text,
  };
}

/**
 * 传给插件的输入：只保留插件自己声明的命令前缀后面的正文。
 *
 * `json {"a":1}` 打开 JSON 插件时，插件要的是 `{"a":1}`；
 * 只用标题 / 关键词找到插件（如 `二维码`）时正文为空，避免把搜索词当成插件内容。
 * @param command 被激活的命令。
 * @param text 输入框原文。
 * @returns 前缀后的正文；没命中前缀时为空串。
 */
export function payloadFor(command: LauncherCommand, text: string): string {
  if (!command.prefixes.length) return text.trim();
  const context = buildContext(text, command.prefixes);
  return context.prefix ? context.body : "";
}
