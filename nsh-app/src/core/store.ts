// 插件键值存储：每个插件一个 JSON 文件，互不可见。
// 核心读写、5 MB 配额与并发串行化在 Rust（qingqi-native 的 Host）完成，
// 这里只传目录与插件 id，并把 HostOutcome 解析成业务值。
import { Host } from "qingqi-native";
import type { HostOutcome } from "qingqi-native";
import { paths } from "./paths";

/**
 * 解析宿主存储调用的结果：失败时抛错，成功时返回 `data` 里的字段。
 * @param outcome 原生层返回的统一结果。
 * @param action 动作名，用于错误信息。
 * @returns data 解析后的对象。
 */
function unwrap<T>(outcome: HostOutcome, action: string): T {
  if (!outcome.ok) throw Object.assign(new Error(`${action}：${outcome.error}`), { code: "E_INTERNAL" });
  try {
    return JSON.parse(outcome.data || "{}") as T;
  } catch {
    throw Object.assign(new Error(`${action}：原生层返回了无法解析的数据`), { code: "E_INTERNAL" });
  }
}

/** 插件键值存储，按 owner（插件 id）隔离。 */
export const store = {
  /**
   * 读取一个键。
   * @param owner 插件 id。
   * @param key 键名。
   * @returns 不存在时返回 `null`。
   */
  async get<T = unknown>(owner: string, key: string): Promise<T | null> {
    const result = unwrap<{ value: T | null }>(Host.storeGet(paths.store, owner, key), "读取存储");
    return result.value ?? null;
  },

  /**
   * 写入一个键（覆盖），值会被 JSON 序列化。
   * @param owner 插件 id。
   * @param key 键名。
   * @param value 任意可序列化值。
   */
  async set(owner: string, key: string, value: unknown): Promise<void> {
    unwrap(Host.storeSet(paths.store, owner, key, JSON.stringify(value) ?? "null"), "写入存储");
  },

  /**
   * 删除一个键。
   * @param owner 插件 id。
   * @param key 键名。
   */
  async remove(owner: string, key: string): Promise<void> {
    unwrap(Host.storeRemove(paths.store, owner, key), "删除存储键");
  },

  /**
   * 列出全部键。
   * @param owner 插件 id。
   * @returns 键名数组。
   */
  async keys(owner: string): Promise<string[]> {
    return unwrap<{ keys: string[] }>(Host.storeKeys(paths.store, owner), "列出存储键").keys;
  },

  /**
   * 清空当前插件的全部键值。
   * @param owner 插件 id。
   */
  async clear(owner: string): Promise<void> {
    unwrap(Host.storeClear(paths.store, owner), "清空存储");
  },
};
