// 高级引擎工厂：engines.*（helper / download / display / proxy / api / capture / remote）。
// 内置插件专用；实现全部在 core/engines 或原生模块，这里只做绑定与事件过滤。
import { Capture, Curl } from "qingqi-native";
import type { ParsedCurl, Qingqi } from "../types";
import { hostError } from "../errors";
import {
  downloadEngine,
  displayEngine,
  onEngineEvent,
  proxyEngine,
  remoteEngine,
} from "../../core/engines";
import { HELPERS, isHelperRunning, spawnHelper } from "../helpers";
import { toCaptureRule } from "./shared";

type Cleanups = (() => void)[];

/** 把原生抓包状态（snake_case 字段）收敛成契约里的 CaptureStatus。 */
function toCaptureStatus(status: {
  running: boolean;
  port: number;
  count: number;
  https_decrypt?: boolean;
  error: string;
}) {
  return {
    running: status.running,
    port: status.port,
    count: status.count,
    httpsDecrypt: status.https_decrypt ?? false,
    error: status.error,
  };
}

export function createEnginesApi(owner: string, cleanups: Cleanups): Qingqi["engines"] {
  return {
    helper: {
      spawn: async (name) => spawnHelper(name),
      isRunning: async (name) => isHelperRunning(name),
      list: async () => HELPERS.map((helper) => ({ ...helper, available: true })),
    },
    download: {
      add: (opts) => downloadEngine.add(opts),
      start: (id) => downloadEngine.start(id),
      pause: (id) => downloadEngine.pause(id),
      resume: (id) => downloadEngine.resume(id),
      remove: (id, opts) => downloadEngine.remove(id, opts),
      list: async () => downloadEngine.list(),
      onProgress: (cb) => {
        const dispose = onEngineEvent((event) => {
          if (event.type === "download.progress") cb(event.payload as never);
        });
        cleanups.push(dispose);
        return dispose;
      },
    },
    display: {
      screens: () => displayEngine.screens(),
      list: (screenId) => displayEngine.list(screenId),
      snapshot: () => displayEngine.snapshot(),
      apply: (modeId, revertInSecs) => displayEngine.apply(modeId, revertInSecs),
      confirm: () => displayEngine.confirm(),
      restore: () => displayEngine.restore(),
      onEvent: (cb) => {
        const dispose = onEngineEvent((event) => {
          if (event.type.startsWith("display.")) cb(event);
        });
        cleanups.push(dispose);
        return dispose;
      },
    },
    proxy: {
      status: () => proxyEngine.status(),
      enable: (opts) => proxyEngine.enable(opts),
      disable: () => proxyEngine.disable(),
    },
    api: {
      // cURL 解析在 Rust 侧完成（curl::parse），TS 只做 HostError 包装与 JSON 还原。
      parseCurl: async (command) => {
        const outcome = Curl.parse(command);
        if (!outcome.ok) throw hostError("E_INVALID", outcome.error || "无法解析 cURL 命令");
        const raw = JSON.parse(outcome.data) as {
          method: string;
          url: string;
          path: string;
          headers: { key: string; value: string }[];
          body: string;
          body_mode: string;
          auth_type: string;
          auth_value: string;
          cookies: { key: string; value: string }[];
          variables: string[];
        };
        return {
          method: raw.method,
          url: raw.url,
          path: raw.path,
          headers: raw.headers,
          body: raw.body,
          bodyMode: raw.body_mode as ParsedCurl["bodyMode"],
          authType: raw.auth_type as ParsedCurl["authType"],
          authValue: raw.auth_value,
          cookies: raw.cookies,
          variables: raw.variables,
        };
      },
    },
    capture: {
      start: async (port = 8899) => toCaptureStatus(Capture.start(port)),
      stop: async () => toCaptureStatus(Capture.stop()),
      status: async () => toCaptureStatus(Capture.status()),
      list: async () => Capture.list(),
      clear: async () => Capture.clear(),
      setNote: async (id, note) => Capture.setNote(id, note),
      rules: async () => Capture.rules().map(toCaptureRule),
      addRule: async (rule) =>
        toCaptureRule(
          Capture.addRule(
            rule.kind,
            rule.pattern ?? "*",
            rule.method ?? "",
            rule.status ?? 0,
            rule.body ?? "",
            rule.target ?? ""
          )
        ),
      clearRules: async () => Capture.clearRules(),
      removeRule: async (id) => Capture.removeRule(id),
      toggleRule: async (id, enabled) => Capture.toggleRule(id, enabled),
      setDelay: async (ms) => Capture.setDelay(Math.max(0, Math.min(10_000, Math.round(ms)))),
      delay: async () => Capture.delay(),
      pending: async () =>
        Capture.pending().map((item) => ({
          id: item.id,
          ruleId: item.ruleId,
          method: item.method,
          url: item.url,
          host: item.host,
          path: item.path,
          headers: item.headers,
          body: item.body,
        })),
      decide: async (id, options) =>
        Capture.decide(id, options.action, options.status ?? 0, options.body ?? ""),
      setHttpsDecrypt: async (enabled) => Capture.setHttpsDecrypt(enabled),
      caPem: async () => Capture.caPem(),
    },
    remote: {
      connect: (opts) => remoteEngine.connect(opts),
      write: (id, data) => remoteEngine.write(id, data),
      exec: (id, command) => remoteEngine.exec(id, command),
      disconnect: (id) => remoteEngine.disconnect(id),
      list: async () => remoteEngine.list(),
      onEvent: (cb) => {
        const dispose = onEngineEvent(cb);
        cleanups.push(dispose);
        return dispose;
      },
    },
  };
}
