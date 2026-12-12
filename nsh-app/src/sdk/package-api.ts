import { host } from "nsh";
import type { Qingqi, SpawnHandle } from "./types";
import { decodeValue, encodeValue, type RemoteFunction } from "./package-protocol";

/** 创建独立引擎中的宿主 API，回调与句柄通过原生 host channel 传输。 */
export function createPackageApi(id: string, form: () => "inline" | "window") {
  const callbacks = new Map<string, RemoteFunction>();
  let sequence = 0;
  const encode = (value: unknown) => encodeValue(value, (fn) => {
    const key = String(++sequence);
    callbacks.set(key, fn);
    return key;
  });
  const decode = (value: unknown): any => decodeValue(value, (key) => (...args: unknown[]) => invoke("@function", [key, ...args]));
  const stop = host.on<{ id: string; args: unknown }>("qingqi.callback", (message) => {
    callbacks.get(message.id)?.(...decode(message.args));
  });

  async function invoke(path: string, args: unknown[]): Promise<any> {
    const result = await host.call<{ ok: boolean; value?: unknown; error?: { code: string; message: string } }>("qingqi.call", { path, args: encode(args) });
    if (!result.ok) throw Object.assign(new Error(result.error?.message ?? "宿主调用失败"), result.error, { name: "HostError" });
    return decode(result.value);
  }

  function subscribe(path: string, args: unknown[]): () => void {
    let disposed = false;
    let dispose: (() => void) | undefined;
    void invoke(path, args).then((off) => {
      if (typeof off !== "function") return;
      if (disposed) void off();
      else dispose = off;
    }).catch(console.error);
    return () => {
      if (disposed) return;
      disposed = true;
      if (dispose) void dispose();
    };
  }

  const subscriptions = new Set(["clipboard.history.onChange", "settings.onChange", "events.on", "commands.register", "tray.contribute", "engines.download.onProgress", "engines.display.onEvent", "engines.remote.onEvent"]);
  function namespace(path: string[]): unknown {
    return new Proxy((...args: unknown[]) => {
      const name = path.join(".");
      return subscriptions.has(name) ? subscribe(name, args) : invoke(name, args);
    }, {
      get(_target, key) {
        if (typeof key !== "string" || key === "then" || key === "toJSON") return undefined;
        if (!path.length && key === "pluginId") return id;
        if (path.join(".") === "window" && key === "current") return form;
        if (path.join(".") === "proc" && key === "spawn") return spawn;
        return namespace([...path, key]);
      },
    });
  }

  function spawn(command: string, args: string[] = [], options?: unknown): SpawnHandle {
    const listeners = new Map<string, RemoteFunction[]>();
    const buffered: Array<{ event: string; value: unknown }> = [];
    let pid = 0;
    const receive = (event: string, value: unknown) => {
      const targets = listeners.get(event);
      if (targets?.length) targets.forEach((listener) => listener(value));
      else buffered.push({ event, value });
    };
    const pending = invoke("proc.spawn", [command, args, options, receive]);
    void pending.then((child) => { pid = child.pid; }).catch((error) => {
      receive("stderr", error.message ?? String(error));
      receive("exit", { code: -1 });
    });
    const commandChild = (method: string, values: unknown[] = []) => {
      void pending.then((child) => child[method](...values)).catch(console.error);
    };
    return {
      get pid() { return pid; },
      on(event: string, cb: RemoteFunction) {
        listeners.set(event, [...(listeners.get(event) ?? []), cb]);
        const waiting = buffered.filter((item) => item.event === event);
        for (let index = buffered.length - 1; index >= 0; index--) {
          if (buffered[index].event === event) buffered.splice(index, 1);
        }
        waiting.forEach((item) => cb(item.value));
      },
      write: (text) => commandChild("write", [text]),
      end: () => commandChild("end"),
      kill: () => commandChild("kill"),
    };
  }

  return {
    api: namespace([]) as Qingqi,
    invoke,
    subscribe,
    dispose() { stop(); callbacks.clear(); },
  };
}
