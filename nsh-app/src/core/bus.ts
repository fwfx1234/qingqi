// 全局事件总线：跨插件广播，不做持久化，不做回放。
const topics = new Map<string, Set<(payload: unknown) => void>>();

export const bus = {
  emit(topic: string, payload?: unknown): void {
    for (const listener of topics.get(topic) ?? []) {
      try {
        listener(payload);
      } catch {
        // 订阅者的异常不影响其他订阅者。
      }
    }
  },
  on(topic: string, cb: (payload: unknown) => void): () => void {
    const set = topics.get(topic) ?? new Set();
    set.add(cb);
    topics.set(topic, set);
    return () => set.delete(cb);
  },
};
