// 每个原生插件实例独立持有宿主能力、远程函数与取消订阅函数。
import { createHostApi } from "../sdk/host-api";
import { decodeValue, encodeValue, type RemoteFunction } from "../sdk/package-protocol";
import type { PluginContext } from "../sdk/types";

export interface PackageRequest { seq: string; path: string; args: unknown[] }

export function createPackageRpc(ctx: PluginContext, emit: (event: { id: string; args: unknown }) => void) {
  const api = createHostApi(ctx.id);
  const functions = new Map<string, RemoteFunction>();
  const disposers = new Set<() => void>();
  let sequence = 0;
  let closed = false;
  const encode = (value: unknown) => encodeValue(value, (fn) => {
    const id = String(++sequence);
    functions.set(id, fn);
    return id;
  });
  const callback = (id: string) => (...args: unknown[]) => {
    if (!closed) emit({ id, args: encode(args) });
  };

  return {
    async call(message: PackageRequest): Promise<unknown> {
      if (closed) throw new Error("插件实例已关闭");
      if (!Array.isArray(message.args)) throw new Error("宿主 API 参数必须为数组");
      const args = decodeValue(message.args, callback) as unknown[];
      let result: unknown;
      if (message.path === "@function") {
        const fn = functions.get(String(args.shift()));
        if (!fn) throw new Error("远程函数已失效");
        result = await fn(...args);
      } else if (message.path === "@context") {
        const method = args.shift();
        if (method === "detach") result = await ctx.inline?.detach();
        else if (method === "attach") result = await ctx.window?.attach();
        else if (method === "setHeight") result = ctx.inline?.setHeight(Number(args[0]));
        else if (method === "onInput") result = ctx.inline?.onInput(args[0] as (text: string) => void);
        else throw new Error("上下文方法非法");
      } else {
        const parts = message.path.split(".");
        const allowed = ["app", "fs", "store", "db", "secrets", "clipboard", "data", "media", "net", "proc", "window", "notify", "commands", "settings", "events", "hotkey", "tray", "i18n", "engines"];
        if (!allowed.includes(parts[0]) || parts.some((part) => !/^[a-zA-Z][a-zA-Z0-9]*$/.test(part) || ["constructor", "prototype"].includes(part))) throw new Error("宿主 API 路径非法");
        let owner: any = api;
        for (const part of parts.slice(0, -1)) {
          if (!owner || !Object.hasOwn(owner, part)) throw new Error("宿主 API 路径不存在");
          owner = owner[part];
        }
        const key = parts[parts.length - 1];
        if (!owner || !Object.hasOwn(owner, key) || typeof owner[key] !== "function") throw new Error(`宿主没有能力 ${message.path}`);
        if (message.path === "proc.spawn") {
          const listener = args[3] as (event: string, value: unknown) => void;
          const child = api.proc.spawn(args[0] as string, args[1] as string[], args[2] as never);
          disposers.add(() => child.kill());
          child.on("stdout", (text) => listener("stdout", text));
          child.on("stderr", (text) => listener("stderr", text));
          child.on("exit", (event) => listener("exit", event));
          result = child;
        } else result = await owner[key](...args);
      }
      if (typeof result === "function") {
        if (closed) { result(); return null; }
        disposers.add(result as () => void);
      }
      return encode(result ?? null);
    },
    dispose() {
      closed = true;
      for (const dispose of disposers) {
        try { dispose(); } catch { /* 继续释放其余资源。 */ }
      }
      disposers.clear();
      functions.clear();
      api.dispose();
    },
  };
}
