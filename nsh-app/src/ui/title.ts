// 标题栏注入：把「状态摘要」与「窗口级动作」写进宿主标题栏。
//
// 这两个动作在渲染期调用（`ctx.setNote` / `ctx.setTitleExtra` 内部写宿主信号），
// 所以必须去重：同一份内容只写一次，否则每次重渲染都会推一次宿主状态。
// 这里用模块级 Map 记住每个插件上次写过的内容，内容没变就直接跳过。
import type { JSX } from "nsh";
import type { PluginContext } from "../sdk";

/** 每个插件上次写入的标题栏摘要。 */
const lastNote = new Map<string, string>();
/** 每个插件上次写入的动作标识：动作没变就不重建元素树。 */
const lastExtraKey = new Map<string, string>();

/**
 * 设置标题栏右侧的状态摘要（去重）。
 *
 * @param ctx 插件上下文。
 * @param note 要显示的摘要；空串表示清除。
 * @returns 无返回值。
 * @example
 * ```tsx
 * applyNote(ctx, saved > 0 ? `已节省 ${saved}` : "");
 * ```
 */
export function applyNote(ctx: PluginContext | undefined, note: string): void {
  if (!ctx) return;
  if (lastNote.get(ctx.id) === note) return;
  lastNote.set(ctx.id, note);
  ctx.setNote(note);
}

/**
 * 设置标题栏右侧的动作组（按 `key` 去重）。
 *
 * @param ctx 插件上下文。
 * @param key 动作组的身份标识，例如 `"3-新建-删除"`；变化时才重建。
 * @param node 要渲染的元素；`null` 表示清除。
 * @returns 无返回值。
 * @example
 * ```tsx
 * applyExtra(ctx, `count-${actions().length}`, <BtnText label="＋ 新建" onPress={add} />);
 * ```
 */
export function applyExtra(ctx: PluginContext | undefined, key: string, node: JSX.Element | null): void {
  if (!ctx) return;
  if (lastExtraKey.get(ctx.id) === key) return;
  lastExtraKey.set(ctx.id, key);
  ctx.setTitleExtra(node);
}
