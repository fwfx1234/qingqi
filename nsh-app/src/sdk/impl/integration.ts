// 宿主集成工厂：proc / net / window / notify / hotkey / tray / settings / commands / events / i18n。
import { Clipboard, Notifications, locale } from "nsh";
import { GlobalShortcut } from "nsh/desktop";
import { spawn } from "process";
import { t as translate } from "nsh/i18n";
import { Host, Http } from "qingqi-native";
import type { FeatureDescriptor, NetResponse, ProcessResult, Qingqi } from "../types";
import { asHostError, hostError } from "../errors";
import { hostHooks } from "../../core/host";
import { bus } from "../../core/bus";
import { unwrap } from "./shared";

type Cleanups = (() => void)[];

export function createProcApi(): Qingqi["proc"] {
  return {
    run: async (cmd, args, opts): Promise<ProcessResult> => {
      if (!cmd?.trim()) throw hostError("E_INVALID", "命令不能为空");
      const outcome = Host.run(
        cmd,
        JSON.stringify(args ?? []),
        opts?.cwd ?? "",
        opts?.timeoutMs ?? 30_000,
        JSON.stringify(opts?.env ?? {})
      );
      if (!outcome.ok) {
        const timedOut = outcome.error.includes("超时");
        throw hostError(timedOut ? "E_TIMEOUT" : "E_NOT_FOUND", `运行 ${cmd} 失败：${outcome.error}`, {
          retryable: timedOut,
          details: { cmd, args: args ?? [], native: outcome.error },
        });
      }
      return unwrap<ProcessResult>(outcome, "E_INTERNAL", `运行 ${cmd}`);
    },
    spawn: (cmd, args, opts) => {
      let child;
      try {
        child = spawn(cmd, args ?? [], {
          cwd: opts?.cwd ?? null,
          timeoutMs: opts?.timeoutMs ?? null,
          stdin: opts?.stdin ?? "null",
          lines: opts?.lines ?? true,
        });
      } catch (error) {
        throw asHostError(error, "E_NOT_FOUND", `启动命令失败：${cmd}`);
      }
      return {
        pid: child.pid,
        on: (event, cb) => {
          if (event !== "stdout" && event !== "stderr" && event !== "exit") {
            throw hostError("E_INVALID", `未知进程事件：${event}`);
          }
          child.on(event as "stdout", cb as (text: string) => void);
        },
        write: (text) => child.write(text),
        end: () => child.end(),
        kill: () => child.kill(),
      };
    },
    which: async (cmd) => {
      const result = unwrap<{ path: string }>(Host.which(cmd), "E_INTERNAL", `查找命令 ${cmd}`);
      return result.path || null;
    },
  };
}

export function createNetApi(): Qingqi["net"] {
  return {
    request: async (opts): Promise<NetResponse> => {
      if (!opts?.url?.trim()) throw hostError("E_INVALID", "请求 URL 不能为空");
      const outcome = await Http.request(
        opts.url,
        opts.method ?? "GET",
        JSON.stringify(opts.headers ?? {}),
        opts.body ?? "",
        opts.timeoutMs ?? 30_000
      );
      if (!outcome.ok) {
        const timedOut = outcome.error.includes("超时");
        throw hostError(timedOut ? "E_TIMEOUT" : "E_NETWORK", `请求失败：${opts.url}：${outcome.error}`, {
          retryable: true,
          details: { url: opts.url, native: outcome.error },
        });
      }
      return unwrap<NetResponse>(outcome, "E_NETWORK", `请求 ${opts.url}`);
    },
  };
}

export function createWindowApi(owner: string): Qingqi["window"] {
  return {
    detach: async (opts) => {
      hostHooks.openWindow(owner, opts);
    },
    attach: async () => hostHooks.attach(owner),
    close: async () => hostHooks.closePlugin(owner),
    setHeight: (height) => hostHooks.setInlineHeight(owner, height),
    setStatus: (text) => hostHooks.setHeaderNote(owner, text),
    current: () => {
      const form = hostHooks.formOf(owner);
      return form === "inline" || form === "window" || form === "background" ? form : "none";
    },
  };
}

export function createNotifyApi(): Qingqi["notify"] {
  return {
    show: async (opts) => {
      try {
        await Notifications.show({
          id: opts.id ?? `qingqi-${Date.now()}`,
          title: opts.title,
          body: opts.body,
        });
      } catch (error) {
        throw asHostError(error, "E_PERMISSION", "发送系统通知失败");
      }
    },
  };
}

export function createHotkeyApi(cleanups: Cleanups): Qingqi["hotkey"] {
  return {
    register: async (accelerator, cb) => {
      try {
        await GlobalShortcut.register(accelerator, cb);
      } catch (error) {
        throw asHostError(error, "E_CONFLICT", `注册快捷键失败：${accelerator}`);
      }
      const dispose = () => GlobalShortcut.unregister(accelerator);
      cleanups.push(dispose);
      return dispose;
    },
    unregisterAll: async () => {
      GlobalShortcut.unregisterAll();
    },
  };
}

export function createTrayApi(owner: string, cleanups: Cleanups): Qingqi["tray"] {
  return {
    contribute: (id, item) => {
      const dispose = hostHooks.contributeTray(id, item);
      cleanups.push(dispose);
      return dispose;
    },
  };
}

export function createSettingsApi(cleanups: Cleanups): Qingqi["settings"] {
  return {
    get: async <T = unknown>(key: string) => (hostHooks.getSetting<T>(key) ?? null) as T | null,
    set: async (key, value) => hostHooks.setSetting(key, value),
    all: async () => hostHooks.allSettings(),
    onChange: (cb) => {
      const dispose = hostHooks.watchSettings(cb);
      cleanups.push(dispose);
      return dispose;
    },
  };
}

export function createCommandsApi(owner: string): Qingqi["commands"] {
  return {
    register: (features: FeatureDescriptor[]) => hostHooks.registerFeatures(owner, features),
    invoke: async (pluginId, featureId, input) => hostHooks.invoke(pluginId, featureId, input),
    list: async () => hostHooks.descriptors(),
  };
}

export function createEventsApi(cleanups: Cleanups): Qingqi["events"] {
  return {
    emit: (topic, payload) => bus.emit(topic, payload),
    on: (topic, cb) => {
      const dispose = bus.on(topic, cb);
      cleanups.push(dispose);
      return dispose;
    },
  };
}

export function createI18nApi(): Qingqi["i18n"] {
  return {
    locale: async () => locale(),
    t: (key, fallback) => {
      const text = translate(key);
      // nsh 对未登记的 key 返回 "<locale>.<key>"；这种情况视为未命中。
      if (text === key || text.endsWith(`.${key}`)) return fallback ?? key;
      return text;
    },
  };
}
