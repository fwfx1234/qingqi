// 引擎事件总线：download / display / remote 等重引擎共用的订阅通道。
// 插件通过宿主 API 的 engines.*.onEvent 订阅，引擎内部只管 emit。
import type { HelperEvent } from "../../sdk/types";

type Listener = (event: HelperEvent) => void;

const listeners = new Set<Listener>();

/** 广播一次引擎事件；单个订阅者抛错不影响其余订阅者与引擎本身。 */
export function emit(event: HelperEvent): void {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // 插件回调异常不能打断引擎。
    }
  }
}

/**
 * 订阅引擎事件。
 * @param cb 事件回调。
 * @returns 取消订阅的函数。
 */
export function onEngineEvent(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
