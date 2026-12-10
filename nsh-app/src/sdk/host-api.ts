// 宿主 API 实现：qingqi.* 的每个能力都落到 Rust 原生模块或 nsh 宿主能力上。
// TS 层只负责参数归一、JSON 解析与 HostError 包装，不在这里编造返回值。
// 类型契约与 JSDoc 见 ./types.ts；Rust 侧实现见 ext/qingqi-native/src/host.rs。
import { Clipboard, Notifications, appInfo, locale } from "nsh";
import { Application, GlobalShortcut } from "nsh/desktop";
import { t as translate } from "nsh/i18n";
import { spawn } from "process";
import { homedir } from "os";
import { Capture, Curl, Db, Host, Http, Image, Json, Qr } from "qingqi-native";
import type { HostOutcome } from "qingqi-native";
import type {
  AppInfo,
  CaptureRule,
  CompressedImage,
  DbRunResult,
  ErrorCode,
  FeatureDescriptor,
  FsEntry,
  HelperEvent,
  HelperHandle,
  HostError,
  ParsedCurl,
  ImageCompressOptions,
  NetResponse,
  ProcessResult,
  Qingqi,
} from "./types";
import { batch, fileFor, query, run, tableFor } from "../core/db";
import { store } from "../core/store";
import {
  capture as captureClipboard,
  historyAdd,
  historyClear,
  historyCount,
  historyGet,
  historyPin,
  historyQuery,
  historyRemove,
  markSeen,
  onChange as onClipboardHistoryChange,
} from "../core/clipboard";
import { hostHooks } from "../core/host";
import { bus } from "../core/bus";
import { downloadEngine, displayEngine, onEngineEvent, proxyEngine, remoteEngine } from "../core/engines";
import { paths } from "../core/paths";
import { APP_VERSION, NSH_VERSION, API_VERSION } from "../core/version";

/**
 * 构造一个宿主 API 错误。所有 `qingqi.*` 方法失败时抛这个类型。
 *
 * @param code 机器可读错误码，供 `isHostError()` 之后分支处理。
 * @param message 面向插件作者的原因描述。
 * @param opts.retryable 是否值得稍后重试（超时、忙、网络为 true）。
 * @param opts.details 诊断上下文（路径、命令、响应码等）。
 */
function hostError(
  code: ErrorCode,
  message: string,
  opts?: { retryable?: boolean; details?: Record<string, unknown> }
): HostError {
  return Object.assign(new Error(message), {
    code,
    retryable: opts?.retryable ?? false,
    details: opts?.details,
    name: "HostError" as const,
  });
}

/**
 * 判断一个异常是否宿主 API 抛出的 {@link HostError}。
 *
 * @example
 * ```ts
 * try {
 *   await qingqi.fs.read("/etc/secret");
 * } catch (error) {
 *   if (isHostError(error) && error.code === "E_PERMISSION") {
 *     showTip("没有读取权限");
 *   }
 * }
 * ```
 */
export function isHostError(value: unknown): value is HostError {
  return (
    value instanceof Error &&
    (value as { name?: string }).name === "HostError" &&
    typeof (value as { code?: string }).code === "string"
  );
}

/**
 * 把 Rust 侧规则对象收敛成契约里的 {@link CaptureRule}。
 * 原生层用字符串表达 `kind`，这里收窄成联合类型，越界值按 `mock` 处理。
 *
 * @param rule 原生模块返回的规则。
 * @returns 可直接交给插件使用的规则对象。
 */
function toCaptureRule(rule: {
  id: number;
  kind: string;
  pattern: string;
  method: string;
  enabled: boolean;
  status: number;
  body: string;
  target: string;
  hits: number;
}): CaptureRule {
  const kind =
    rule.kind === "rewrite" || rule.kind === "block" || rule.kind === "breakpoint" ? rule.kind : "mock";
  return {
    id: rule.id,
    kind,
    pattern: rule.pattern,
    method: rule.method,
    enabled: rule.enabled,
    status: rule.status,
    body: rule.body,
    target: rule.target,
    hits: rule.hits,
  };
}

/**
 * 把底层异常包装为 HostError；已经是 HostError 则原样透传。
 * @param error 捕获到的原始异常。
 * @param code 包装后使用的错误码。
 * @param message 面向插件作者的错误描述。
 * @returns 统一的宿主错误对象。
 */
function asHostError(error: unknown, code: ErrorCode, message: string): HostError {
  if (isHostError(error)) return error;
  return hostError(code, message, {
    details: { cause: error instanceof Error ? error.message : String(error) },
  });
}

/**
 * 解析 Rust 宿主能力的结果；`ok` 为 false 时抛 {@link HostError}。
 * 原生能力的失败文本进入 `details`，便于定位是哪一步出了问题。
 * @typeParam T 期望的结果类型。
 * @param outcome 原生模块返回的统一结果对象。
 * @param code 失败时使用的错误码。
 * @param action 当前动作名，用于拼错误信息。
 * @returns 解析后的结果数据。
 * @throws {@link HostError} 原生层报告失败或返回数据无法解析。
 */
function unwrap<T>(outcome: HostOutcome, code: ErrorCode, action: string): T {
  if (!outcome.ok) {
    throw hostError(code, `${action}：${outcome.error}`, { details: { action, native: outcome.error } });
  }
  try {
    return JSON.parse(outcome.data || "{}") as T;
  } catch {
    throw hostError("E_INTERNAL", `${action}：原生层返回了无法解析的数据`, {
      details: { action, raw: outcome.data },
    });
  }
}

/**
 * 按扩展名猜输出格式：`compressFile` 未显式指定 `format` 时使用。
 * @param path 目标文件路径。
 * @returns `"jpeg"` / `"webp"` / `"png"`，无法识别时按 PNG 处理。
 */
function guessFormat(path: string): string {
  const dot = path.lastIndexOf(".");
  const ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  if (ext === "webp") return "webp";
  return "png";
}

/**
 * 把原始字节编码为 base64 字符串。module 边界用字符串传字节，这里是纯格式转换。
 * @param bytes 要编码的字节数组。
 * @returns base64 编码的文本。
 */
function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(n >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? alphabet[n & 63] : "=";
  }
  return out;
}

/**
 * 把 base64 字符串解码为原始字节。module 边界用字符串传字节，这里是纯格式转换。
 * @param base64 base64 编码的文本。
 * @returns 解码后的字节数组。
 */
function bytesFromBase64(base64: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, "");
  const length = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(length);
  let acc = 0;
  let bits = 0;
  let index = 0;
  for (const char of clean) {
    const value = alphabet.indexOf(char);
    if (value < 0) continue;
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (acc >> bits) & 0xff;
    }
  }
  return index === length ? out : out.subarray(0, index);
}

/**
 * 调用原生 JSON 处理；解析/查询失败时抛 HostError 而不是返回 error 字段。
 * @param input JSON 文本。
 * @param queryText 查询表达式，非 query 模式时传空串。
 * @param mode 处理模式。
 * @returns 处理后的 JSON 文本。
 * @throws {@link HostError} `E_INVALID` 输入为空、JSON 非法或查询失败。
 */
function jsonRun(input: string, queryText: string, mode: "format" | "compact" | "validate" | "query"): string {
  if (!input.trim()) throw hostError("E_INVALID", "请输入 JSON");
  const result = Json.process(input, queryText, mode);
  if (result.error) {
    throw hostError("E_INVALID", result.error.message, {
      details: { line: result.error.line, column: result.error.column, phase: result.error.phase },
    });
  }
  return result.output;
}

/**
 * 创建按插件 id 隔离的宿主 API。
 *
 * 同一份代码在不同插件 id 下拥有独立的 store / db / secrets 文件，
 * 其他命名空间（fs、剪贴板、网络等）与宿主共享系统资源。
 *
 * @param pluginId 反向域名插件 id，如 `"com.example.hello"`。
 * @returns 绑定到该插件的 {@link Qingqi} 实例。
 *
 * @example
 * ```ts
 * const qingqi = createHostApi("com.example.hello");
 * await qingqi.store.set("lastOpen", Date.now());
 * const rows = await qingqi.clipboard.history.query({ limit: 10 });
 * ```
 */
export function createHostApi(pluginId: string): Qingqi {
  const owner = pluginId || "com.qingqi.host";
  const cleanups: (() => void)[] = [];

  const hostApi: Qingqi = {
    pluginId: owner,

    app: {
      info: async (): Promise<AppInfo> =>
        unwrap<AppInfo>(Host.info(APP_VERSION, API_VERSION, NSH_VERSION), "E_INTERNAL", "读取应用信息"),
      paths: async () => ({ ...paths }),
      openExternal: async (target) => {
        if (!target?.trim()) throw hostError("E_INVALID", "打开目标不能为空");
        unwrap(Host.open(target), "E_INVALID", `打开 ${target}`);
      },
      revealInFolder: async (path) => {
        unwrap(Host.reveal(path), "E_NOT_FOUND", `定位 ${path}`);
      },
      quit: () => Application.quit(),
      relaunch: () => Application.restart(),
    },

    fs: {
      read: async (path) => unwrap<{ data: string }>(Host.readText(path), "E_NOT_FOUND", `读取 ${path}`).data,
      readBytes: async (path) =>
        bytesFromBase64(unwrap<{ data: string }>(Host.readBytes(path), "E_NOT_FOUND", `读取 ${path}`).data),
      write: async (path, data) => {
        const outcome =
          typeof data === "string"
            ? Host.writeText(path, data)
            : Host.writeBytes(path, bytesToBase64(data));
        unwrap(outcome, "E_PERMISSION", `写入 ${path}`);
      },
      append: async (path, data) => {
        unwrap(Host.appendText(path, data), "E_PERMISSION", `追加 ${path}`);
      },
      exists: async (path) => unwrap<{ exists: boolean }>(Host.exists(path), "E_INTERNAL", `检查 ${path}`).exists,
      list: async (path) => unwrap<FsEntry[]>(Host.list(path), "E_NOT_FOUND", `列出目录 ${path}`),
      stat: async (path) => unwrap<FsEntry>(Host.stat(path), "E_NOT_FOUND", `读取元信息 ${path}`),
      mkdir: async (path) => {
        unwrap(Host.mkdir(path), "E_PERMISSION", `创建目录 ${path}`);
      },
      remove: async (path, opts) => {
        // 原生实现会递归删除整棵树；非递归时先校验目录是否为空，避免误删。
        if (!opts?.recursive) {
          const info = unwrap<FsEntry>(Host.stat(path), "E_NOT_FOUND", `读取元信息 ${path}`);
          if (info.isDir) {
            const entries = unwrap<FsEntry[]>(Host.list(path), "E_NOT_FOUND", `列出目录 ${path}`);
            if (entries.length) throw hostError("E_CONFLICT", "目录非空，删除时需要 opts.recursive = true");
          }
        }
        unwrap(Host.removeTree(path), "E_NOT_FOUND", `删除 ${path}`);
      },
      copy: async (from, to) => {
        unwrap(Host.copy(from, to), "E_NOT_FOUND", `复制 ${from} → ${to}`);
      },
      move: async (from, to) => {
        unwrap(Host.movePath(from, to), "E_NOT_FOUND", `移动 ${from} → ${to}`);
      },
    },

    store: {
      get: (key) => store.get(owner, key),
      set: (key, value) => store.set(owner, key, value),
      remove: (key) => store.remove(owner, key),
      keys: () => store.keys(owner),
      clear: () => store.clear(owner),
    },

    db: {
      run: async (sql, params = []) => run(owner, sql, params),
      query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
        query<T>(owner, sql, params),
      exec: async (sql) => {
        run(owner, sql);
      },
      transaction: async (fn) => {
        const ops: { sql: string; params?: unknown[] }[] = [];
        fn({ run: (sql, params = []) => ops.push({ sql, params }) });
        if (ops.length) batch(owner, ops);
      },
      migrate: async (version, sql) => {
        if (!Number.isInteger(version) || version < 1) {
          throw hostError("E_INVALID", "迁移版本必须是正整数");
        }
        unwrap(
          Db.migrate(fileFor(owner), tableFor(owner, "migrations"), version, sql),
          "E_INTERNAL",
          `迁移到版本 ${version}`
        );
      },
      collection: <T extends Record<string, unknown>>(name: string) => {
        const table = tableFor(owner, name);
        const file = fileFor(owner);
        /** 调 Rust 集合操作。 */
        const call = <R>(op: string, payload: Record<string, unknown>): R =>
          unwrap<R>(Db.collection(file, table, op, JSON.stringify(payload)), "E_INTERNAL", `集合 ${name}.${op}`);
        call("ensure", {});
        return {
          insert: async (doc: T): Promise<DbRunResult> => call("insert", { doc }),
          insertMany: async (docs: T[]): Promise<DbRunResult> => call("insertMany", { docs }),
          find: async (where, opts) => call<T[]>("find", { where: where ?? {}, opts: opts ?? {} }),
          update: async (where, patch): Promise<DbRunResult> => call("update", { where: where ?? {}, patch }),
          remove: async (where) => call<DbRunResult>("remove", { where: where ?? {} }),
          count: async (where) => call<{ count: number }>("count", { where: where ?? {} }).count,
          clear: async () => {
            call("clear", {});
          },
        };
      },
    },

    secrets: {
      get: async (key) => {
        const result = unwrap<{ value: string }>(Host.secretsGet(paths.secrets, owner, key), "E_INTERNAL", `读取密钥 ${key}`);
        return result.value || null;
      },
      set: async (key, value) => {
        unwrap(Host.secretsSet(paths.secrets, owner, key, value), "E_PERMISSION", `写入密钥 ${key}`);
      },
      remove: async (key) => {
        unwrap(Host.secretsRemove(paths.secrets, owner, key), "E_INTERNAL", `删除密钥 ${key}`);
      },
      list: async () =>
        unwrap<{ keys: string[] }>(Host.secretsList(paths.secrets, owner), "E_INTERNAL", "列出密钥").keys,
    },

    clipboard: {
      readText: () => Clipboard.readText(),
      writeText: async (text) => {
        markSeen(text);
        try {
          await Clipboard.writeText(text);
        } catch (error) {
          throw asHostError(error, "E_PERMISSION", "写入系统剪贴板失败");
        }
      },
      readImage: async () => {
        const image = await Clipboard.readImage();
        return image ? { url: image.url, width: image.size.width, height: image.size.height } : null;
      },
      writeImage: (src) => Clipboard.writeImage(src),
      readFiles: async () =>
        (await Clipboard.readFiles()).map((url) => {
          try {
            return decodeURIComponent(url.replace(/^file:\/\//, ""));
          } catch {
            return url;
          }
        }),
      history: {
        query: async (opts) => historyQuery(opts),
        count: async (kind) => historyCount(kind),
        get: async (id) => historyGet(id),
        add: async (record) => historyAdd(record),
        pin: async (id, pinned) => historyPin(id, pinned),
        remove: async (id) => historyRemove(id),
        clear: async (opts) => historyClear(opts?.keepPinned ?? true),
        capture: async () => captureClipboard(),
        onChange: (cb) => {
          const dispose = onClipboardHistoryChange(cb);
          cleanups.push(dispose);
          return dispose;
        },
      },
    },

    media: {
      image: {
        compress: async (data: string, opts?: ImageCompressOptions): Promise<CompressedImage> => {
          const result = Image.compress(
            data,
            opts?.format ?? "webp",
            opts?.quality ?? 80,
            opts?.keepAlpha ?? true,
            opts?.maxDimension ?? 0
          );
          if (result.error) throw hostError("E_INVALID", result.error);
          return {
            data: result.data,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            originalBytes: result.originalBytes,
          };
        },
        compressFile: async (source, target, opts) => {
          const format = opts?.format ?? guessFormat(target);
          const result = Image.compressFile(
            source,
            target,
            format,
            opts?.quality ?? 80,
            opts?.keepAlpha ?? true,
            opts?.maxDimension ?? 0
          );
          if (result.error) throw hostError("E_INVALID", result.error);
          return {
            path: target,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            originalBytes: result.originalBytes,
          };
        },
        probe: async (path) => {
          const result = Image.probe(path);
          if (result.error) throw hostError("E_NOT_FOUND", result.error);
          return { width: result.width, height: result.height, bytes: result.bytes, format: result.format };
        },
      },
      qr: {
        generate: async (text, ec = "M") => {
          const result = Qr.generate(text, ec);
          if (result.error) throw hostError("E_INVALID", result.error);
          return { size: result.size, rows: result.rows };
        },
        png: async (text, opts) => {
          const result = Qr.png(text, opts?.ec ?? "M", opts?.size ?? 320, opts?.border ?? 4);
          if (result.error) throw hostError("E_INVALID", result.error);
          return { data: `data:image/png;base64,${result.data}`, size: result.size };
        },
        decode: async (source) => {
          // 路径与 base64 是两条原生入口：路径走文件读取，其余交给 base64 解码。
          const looksLikePath = !source.startsWith("data:") && !/^[A-Za-z0-9+/=\s]+$/.test(source.slice(0, 64));
          const result = looksLikePath ? Qr.decodeFile(source) : Qr.decode(source);
          if (result.error) throw hostError("E_INVALID", result.error);
          return result.text;
        },
        savePng: async (text, path, opts) => {
          const result = Qr.savePng(text, opts?.ec ?? "M", opts?.size ?? 320, opts?.border ?? 4, path);
          if (result.error) throw hostError("E_PERMISSION", result.error);
          return { path, data: `data:image/png;base64,${result.data}`, size: result.size };
        },
      },
    },

    data: {
      json: {
        format: (input) => jsonRun(input, "", "format"),
        compact: (input) => jsonRun(input, "", "compact"),
        validate: (input) => {
          const result = Json.process(input, "", "validate");
          if (!result.error) return { valid: true };
          return {
            valid: false,
            error: {
              message: result.error.message,
              line: result.error.line,
              column: result.error.column,
              phase: result.error.phase,
            },
          };
        },
        query: (input, query) => jsonRun(input, query, "query"),
        run: (input, query, mode) => {
          const result = Json.process(input, query, mode);
          return {
            output: result.output,
            matches: result.matches,
            status: result.status,
            stats: result.stats
              ? {
                  charCount: result.stats.charCount,
                  lineCount: result.stats.lineCount,
                  kind: result.stats.kind,
                  size: result.stats.size,
                  depth: result.stats.depth,
                }
              : undefined,
            error: result.error
              ? {
                  message: result.error.message,
                  line: result.error.line,
                  column: result.error.column,
                  phase: result.error.phase,
                }
              : undefined,
          };
        },
      },
      base64: {
        encode: (text) => unwrap<{ data: string }>(Host.base64Encode(text), "E_INTERNAL", "base64 编码").data,
        decode: (text) => unwrap<{ data: string }>(Host.base64Decode(text), "E_INTERNAL", "base64 解码").data,
      },
      timestamp: {
        now: () => Date.now(),
        parse: (value) => {
          const text = String(value);
          const numeric = unwrap<{ ms: number | null }>(Host.timestampParse(text), "E_INVALID", "解析时间戳");
          const ms = numeric.ms ?? Date.parse(text);
          if (!Number.isFinite(ms)) return null;
          return { ms, iso: new Date(ms).toISOString(), local: new Date(ms).toLocaleString() };
        },
      },
    },

    proc: {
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
    },

    net: {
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
    },

    window: {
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
    },

    notify: {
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
    },

    hotkey: {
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
    },

    tray: {
      contribute: (id, item) => {
        const dispose = hostHooks.contributeTray(id, item);
        cleanups.push(dispose);
        return dispose;
      },
    },

    settings: {
      get: async <T = unknown>(key: string) => (hostHooks.getSetting<T>(key) ?? null) as T | null,
      set: async (key, value) => hostHooks.setSetting(key, value),
      all: async () => hostHooks.allSettings(),
      onChange: (cb) => hostHooks.watchSettings(cb),
    },

    commands: {
      register: (features: FeatureDescriptor[]) => hostHooks.registerFeatures(owner, features),
      invoke: async (pluginId, featureId, input) => hostHooks.invoke(pluginId, featureId, input),
      list: async () => hostHooks.descriptors(),
    },

    events: {
      emit: (topic, payload) => bus.emit(topic, payload),
      on: (topic, cb) => bus.on(topic, cb),
    },

    i18n: {
      locale: async () => locale(),
      t: (key, fallback) => {
        const text = translate(key);
        // nsh 对未登记的 key 返回 "<locale>.<key>"；这种情况视为未命中。
        if (text === key || text.endsWith(`.${key}`)) return fallback ?? key;
        return text;
      },
    },

    engines: {
      helper: {
        spawn: async (name) => spawnHelper(name),
        isRunning: async (name) => running.has(name),
        list: async () => HELPERS.map((helper) => ({ ...helper, available: true })),
      },
      download: {
        add: (opts) => downloadEngine.add(opts),
        start: (id) => downloadEngine.start(id),
        pause: (id) => downloadEngine.pause(id),
        resume: (id) => downloadEngine.resume(id),
        remove: (id, opts) => downloadEngine.remove(id, opts),
        list: async () => downloadEngine.list(),
        onProgress: (cb) =>
          onEngineEvent((event) => {
            if (event.type === "download.progress") cb(event.payload as never);
          }),
      },
      display: {
        screens: () => displayEngine.screens(),
        list: (screenId) => displayEngine.list(screenId),
        snapshot: () => displayEngine.snapshot(),
        apply: (modeId, revertInSecs) => displayEngine.apply(modeId, revertInSecs),
        confirm: () => displayEngine.confirm(),
        restore: () => displayEngine.restore(),
        onEvent: (cb) =>
          onEngineEvent((event) => {
            if (event.type.startsWith("display.")) cb(event);
          }),
      },
      proxy: {
        status: () => proxyEngine.status(),
        enable: (opts) => proxyEngine.enable(opts),
        disable: () => proxyEngine.disable(),
      },
      api: {
        // cURL 解析在 Rust 侧完成（`curl::parse`），TS 只做 HostError 包装与 JSON 还原。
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
          // Rust 侧用 snake_case（serde 默认），对外契约是 camelCase。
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
        start: async (port = 8899) => Capture.start(port),
        stop: async () => Capture.stop(),
        status: async () => Capture.status(),
        list: async () => Capture.list(),
        clear: async () => Capture.clear(),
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
      },
      remote: {
        connect: (opts) => remoteEngine.connect(opts),
        write: (id, data) => remoteEngine.write(id, data),
        exec: (id, command) => remoteEngine.exec(id, command),
        disconnect: (id) => remoteEngine.disconnect(id),
        list: async () => remoteEngine.list(),
        onEvent: (cb) => onEngineEvent(cb),
      },
    },

    dispose: () => {
      for (const fn of cleanups.splice(0)) fn();
    },
  };

  return hostApi;
}

const HELPERS = [
  { name: "remote", version: "0.1.0" },
  { name: "proxy", version: "0.1.0" },
  { name: "download", version: "0.1.0" },
  { name: "display", version: "0.1.0" },
];

const running = new Set<string>();

/**
 * 启动一个进程内 helper。helper 与引擎共享进程，`pid` 固定为 0。
 * @param name helper 名，必须是 {@link HELPERS} 中的名字。
 * @returns 可 RPC、可订阅事件、可关闭的 helper 句柄。
 * @throws {@link HostError} `E_NOT_FOUND` 名字未知。
 */
async function spawnHelper(name: string): Promise<HelperHandle> {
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

/** 宿主自身使用的 API（设置、关于、剪贴板核心用）。 */
export const hostApi: Qingqi = createHostApi("com.qingqi.host");
export { appInfo, homedir };
