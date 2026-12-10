// 跨形态保留的界面状态。
//
// 插件在内联画布与独立窗口之间切换时，视图会重新挂载，组件里的 `signal()`
// 会回到初始值 —— 用户刚生成的结果、刚填的表单会凭空消失。设计稿要求
// 「切换形态不丢状态」，所以这类状态放在模块级的桶里：同一个插件 id + 名称
// 只有一个信号实例，重新挂载后读到的还是上一次的值。
//
// 约定：
// - 只放「应该跨形态存活」的界面状态（输入、选中项、生成结果）；
// - 不放进程句柄、定时器等与某次挂载绑定的资源；
// - 插件 id 参与键，避免不同插件撞车。
import { signal } from "nsh";
import type { Signal } from "nsh";

/** 全部持久信号的桶：`<pluginId>:<name>` → 信号。 */
const buckets = new Map<string, Signal<unknown>>();

/**
 * 取一个跨形态保留的信号；同键只创建一次。
 *
 * @typeParam T 信号值的类型。
 * @param pluginId 插件 id，用于隔离不同插件的同名状态。
 * @param name 状态名，插件内唯一。
 * @param initial 首次创建时的初始值；之后的重挂载忽略它，沿用已有值。
 * @returns 该键对应的信号。
 * @example
 * ```ts
 * const content = persistent("com.qingqi.qr-code", "content", "");
 * ```
 */
export function persistent<T>(pluginId: string, name: string, initial: T): Signal<T> {
  const key = `${pluginId}:${name}`;
  const saved = buckets.get(key);
  if (saved) return saved as Signal<T>;
  const created = signal(initial);
  buckets.set(key, created as Signal<unknown>);
  return created;
}

/**
 * 清掉某个插件的全部持久状态；插件停用或会话结束时调用。
 *
 * @param pluginId 插件 id。
 * @returns 无返回值。
 * @example
 * ```ts
 * clearPersistent("com.qingqi.qr-code");
 * ```
 */
export function clearPersistent(pluginId: string): void {
  for (const key of [...buckets.keys()]) {
    if (key.startsWith(`${pluginId}:`)) buckets.delete(key);
  }
}
