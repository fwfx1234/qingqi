/**
 * 进程内 helper 注册表。
 *
 * helper 与引擎共享宿主进程，`pid` 固定为 0；这里只负责注册、查找与事件订阅，
 * 实际能力仍由 `core/engines.ts` 的引擎提供。独立成文件后，`host-api.ts`
 * 只保留能力编排，helper 的生命周期可单独测试。
 */
import type { HelperEvent, HelperHandle } from "./types";
import { onEngineEvent, downloadEngine, displayEngine, proxyEngine, remoteEngine } from "../core/engines";
import { hostError } from "./errors";

/** 可启动的 helper 清单；与 SDK 契约中的 `engines.helper.list()` 保持一致。 */
export const HELPERS = [
  { name: "remote", version: "0.1.0" },
  { name: "proxy", version: "0.1.0" },
  { name: "download", version: "0.1.0" },
  { name: "display", version: "0.1.0" },
];

const running = new Set<string>();

/**
 * 查询某个 helper 是否在运行。
 * @param name helper 名。
 * @returns 运行中返回 true。
 */
export function isHelperRunning(name: string): boolean {
  return running.has(name);
}

/**
 * 启动一个进程内 helper。
 *
 * @param name helper 名，必须是 {@link HELPERS} 中的名字。
 * @returns 可 RPC、可订阅事件、可关闭的 helper 句柄。
 * @throws {@link HostError} `E_NOT_FOUND` 名字未知。
 */
export async function spawnHelper(name: string): Promise<HelperHandle> {
  if (!HELPERS.some((helper) => helper.name === name)) {
    throw hostError("E_NOT_FOUND", `unknown helper: ${name}`);
  }
  running.add(name);
  const handlers = new Map<string, (params: unknown) => Promise<unknown>>();
  handlers.set("download.list", async () => downloadEngine.list());
  handlers.set("download.add", async (params) => downloadEngine.add(params as never));
  handlers.set("remote.list", async () => remoteEngine.list());
  handlers.set("remote.connect", async (params) => remoteEngine.connect(params as never));
  handlers.set("display.list", async () => displayEngine.list());
  handlers.set("proxy.status", async () => proxyEngine.status());
  const disposers: (() => void)[] = [];
  return {
    name,
    pid: 0,
    rpc: async <T = unknown,>(method: string, params?: unknown): Promise<T> => {
      const handler = handlers.get(method);
      if (!handler) throw hostError("E_UNSUPPORTED", `helper ${name} has no method ${method}`);
      return (await handler(params)) as T;
    },
    onEvent: async (cb) => {
      const off = onEngineEvent((event) => cb(event as HelperEvent));
      disposers.push(off);
      return off;
    },
    close: async () => {
      for (const fn of disposers.splice(0)) fn();
      running.delete(name);
    },
  };
}
