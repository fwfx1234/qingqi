// 基础能力工厂：app / fs / store / db / secrets。
// 每个工厂接收插件 owner 与资源清理表，返回契约里对应命名空间的实现。
import { Application } from "nsh/desktop";
import type { AppInfo, FsEntry, DbRunResult, Qingqi } from "../types";
import { Host, Db } from "qingqi-native";
import { APP_VERSION, NSH_VERSION, API_VERSION } from "../../core/version";
import { paths } from "../../core/paths";
import { batch, fileFor, query, run, tableFor } from "../../core/db";
import { store } from "../../core/store";
import { hostError } from "../errors";
import { bytesFromBase64, bytesToBase64 } from "../bytes";
import { unwrap } from "./shared";

type Cleanups = (() => void)[];

export function createAppApi(): Qingqi["app"] {
  return {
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
  };
}

export function createFsApi(): Qingqi["fs"] {
  return {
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
  };
}

export function createStoreApi(owner: string): Qingqi["store"] {
  return {
    get: (key) => store.get(owner, key),
    set: (key, value) => store.set(owner, key, value),
    remove: (key) => store.remove(owner, key),
    keys: () => store.keys(owner),
    clear: () => store.clear(owner),
  };
}

export function createDbApi(owner: string): Qingqi["db"] {
  return {
    run: async (sql, params = []) => run(owner, sql, params),
    query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => query<T>(owner, sql, params),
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
  };
}

export function createSecretsApi(owner: string): Qingqi["secrets"] {
  return {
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
  };
}

// Cleanups 类型留作后续命名空间工厂统一签名（当前基础能力不注册全局资源）。
export type { Cleanups };
