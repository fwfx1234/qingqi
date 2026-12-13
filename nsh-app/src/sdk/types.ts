/**
 * QingQi插件 SDK 的公开类型契约。
 *
 * 插件作者能看到的一切都在这里：宿主能力对象 {@link Qingqi}、插件定义
 * {@link PluginDefinition}、运行上下文 {@link PluginContext} 与生命周期钩子。
 *
 * 设计原则：
 * - 命名空间按「能力域」划分，与宿主内部模块、内置插件实现无关；
 * - 所有失败统一抛出 {@link HostError}，不通过返回值传递错误；
 * - 一个能力只有一种入口，不保留同义别名。
 *
 * @packageDocumentation
 */
import type { JSX } from "nsh";

// ─────────────────────────────────────────────────────────────────────────────
// 基础类型
// ─────────────────────────────────────────────────────────────────────────────

/** 宿主 API 失败时的机器可读错误码。可用 `isHostError()` 判断后按码分支。 */
export type ErrorCode =
  /** 目标资源不存在（文件、会话、命令等）。 */
  | "E_NOT_FOUND"
  /** 资源已存在，重复创建被拒绝。 */
  | "E_EXISTS"
  /** 参数或输入数据不合法。 */
  | "E_INVALID"
  /** 缺少系统权限（文件读取、通知、辅助功能等）。 */
  | "E_PERMISSION"
  /** 操作与当前状态冲突（如重复启动、未连接就写入）。 */
  | "E_CONFLICT"
  /** 资源正忙，稍后重试可能成功。 */
  | "E_BUSY"
  /** 操作超时。 */
  | "E_TIMEOUT"
  /** 操作被用户或宿主取消。 */
  | "E_CANCELLED"
  /** 当前平台或宿主版本不支持该能力。 */
  | "E_UNSUPPORTED"
  /** 后端引擎进程已退出或失联。 */
  | "E_ENGINE_GONE"
  /** 网络请求失败（DNS、连接、TLS 等）。 */
  | "E_NETWORK"
  /** 宿主内部错误，通常是 SDK 缺陷；请附带 details 反馈。 */
  | "E_INTERNAL";

/**
 * 宿主 API 抛出的错误。所有 `qingqi.*` 方法失败时都抛这个类型。
 *
 * @example
 * ```ts
 * try {
 *   await qingqi.fs.read("/etc/passwd");
 * } catch (error) {
 *   if (isHostError(error) && error.code === "E_PERMISSION") {
 *     showTip("没有读取权限");
 *   }
 * }
 * ```
 */
export interface HostError extends Error {
  /** 固定为 `"HostError"`，可用于粗略识别。推荐使用 `isHostError()`。 */
  readonly name: "HostError";
  /** 机器可读错误码，用于分支处理。 */
  readonly code: ErrorCode;
  /** 是否可以稍后重试（超时、忙、网络等为 true）。 */
  readonly retryable: boolean;
  /** 附加上下文（路径、命令、响应码等），用于诊断，不保证结构。 */
  readonly details?: Record<string, unknown>;
}

/**
 * 取消订阅函数。调用后对应回调不再触发；重复调用无副作用。
 *
 * 事件类 API（`events.on`、`settings.onChange`、`engines.download.onProgress` 等）
 * 统一返回此类型。插件 deactivate 时应逐个调用。
 */
export type Dispose = () => void;

/** 宿主运行的操作系统。 */
export type Platform = "macos" | "windows" | "linux";

// ─────────────────────────────────────────────────────────────────────────────
// app — 应用身份与环境
// ─────────────────────────────────────────────────────────────────────────────

/** 宿主应用与运行环境的静态信息。由 {@link AppAPI.info} 返回。 */
export interface AppInfo {
  /** 应用名，固定为 `"QingQi"`。 */
  name: string;
  /** 应用版本，如 `"0.9.2"`。 */
  version: string;
  /** 操作系统。 */
  platform: Platform;
  /** CPU 架构，如 `"arm64"`、`"x86_64"`。 */
  arch: string;
  /** SDK 契约版本，如 `"1.0"`。决定 manifest.apiVersion 的兼容范围。 */
  apiVersion: string;
  /** 内嵌运行时版本。 */
  nshVersion: string;
}

/** 宿主的常用目录绝对路径。由 {@link AppAPI.paths} 返回。 */
export interface AppPaths {
  /** 插件可写的私有数据目录。 */
  data: string;
  /** 配置目录。 */
  config: string;
  /** 日志目录。 */
  logs: string;
  /** 用户主目录。 */
  home: string;
  /** 桌面目录。 */
  desktop: string;
  /** 下载目录。 */
  downloads: string;
  /** 系统临时目录。 */
  temp: string;
}

/**
 * 宿主身份、环境与系统级动作。
 *
 * 这是原来 `host` 与 `app` 两个命名空间的合并：两者都描述「宿主是谁、能做什么」，
 * 拆开只会让插件作者困惑该 import 哪一个。
 *
 * @example
 * ```ts
 * const info = await qingqi.app.info();
 * const dirs = await qingqi.app.paths();
 * await qingqi.app.revealInFolder(`${dirs.downloads}/report.pdf`);
 * await qingqi.app.openExternal("https://qingqi.app");
 * ```
 */
export interface AppAPI {
  /**
   * 读取宿主与运行环境信息。
   * @returns 应用名、版本、平台、架构、API 契约版本与 nsh 运行时版本。
   */
  info(): Promise<AppInfo>;
  /**
   * 读取常用目录的绝对路径。
   * @returns 数据、配置、日志、主目录、桌面、下载与临时目录的路径。
   */
  paths(): Promise<AppPaths>;
  /**
   * 用系统默认方式打开 URL 或本地文件。
   * @param target http(s) URL 或绝对路径。
   * @returns 系统处理器接管后兑现。
   * @throws {@link HostError} `E_INVALID` 目标格式非法或系统无可用处理器。
   */
  openExternal(target: string): Promise<void>;
  /**
   * 在文件管理器中定位并选中文件（macOS 上为 Finder）。
   * @param path 要选中的文件绝对路径。
   * @returns 文件管理器接管后兑现。
   * @throws {@link HostError} `E_NOT_FOUND` 路径不存在；`E_INVALID` 系统无法定位。
   */
  revealInFolder(path: string): Promise<void>;
  /**
   * 退出宿主应用。宿主会先广播退出事件再结束进程，插件可在 `deactivate` 里清理。
   * @returns 无返回值。
   */
  quit(): void;
  /**
   * 重启宿主应用：退出后用原启动参数重新拉起。
   * @returns 无返回值。
   */
  relaunch(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// fs — 文件系统
// ─────────────────────────────────────────────────────────────────────────────

/** 一个目录项或文件的元信息。 */
export interface FsEntry {
  /** 文件/目录名（不含路径）。 */
  name: string;
  /** 完整路径。 */
  path: string;
  /** 是否为目录。 */
  isDir: boolean;
  /** 字节大小；目录或无法读取时为 0。 */
  size: number;
  /** 修改时间的毫秒时间戳；无法读取时为 0。 */
  modified: number;
}

/**
 * 文件系统访问。所有 `path` 均为绝对路径；写操作会自动创建缺失的父目录。
 *
 * 文本与二进制读取是两个明确不同的方法：`read` 只做 UTF-8 解码，
 * 需要原始字节请用 {@link FsAPI.readBytes}，需要 base64 请用 `qingqi.data.base64`。
 *
 * @example
 * ```ts
 * await qingqi.fs.write("/tmp/qingqi/note.txt", "你好");
 * const text = await qingqi.fs.read("/tmp/qingqi/note.txt");
 * const files = await qingqi.fs.list("/tmp/qingqi");
 * await qingqi.fs.remove("/tmp/qingqi", { recursive: true });
 * ```
 */
export interface FsAPI {
  /**
   * 以 UTF-8 读取文本内容。
   * @param path 文件绝对路径。
   * @returns 文件的文本内容。
   * @throws {@link HostError} `E_NOT_FOUND` 文件不存在；`E_PERMISSION` 无读取权限。
   */
  read(path: string): Promise<string>;
  /**
   * 读取原始字节，适合图片、压缩包等二进制文件。
   * @param path 文件绝对路径。
   * @returns 文件字节数组。
   * @throws {@link HostError} `E_NOT_FOUND` 文件不存在。
   */
  readBytes(path: string): Promise<Uint8Array>;
  /**
   * 写入文本或字节；父目录不存在时自动创建。
   * @param path 目标文件绝对路径。
   * @param data 要写入的文本或字节。
   * @returns 写入完成后兑现。
   * @throws {@link HostError} `E_PERMISSION` 无写入权限。
   */
  write(path: string, data: string | Uint8Array): Promise<void>;
  /**
   * 在文件末尾追加文本；文件不存在则创建。
   * @param path 目标文件绝对路径。
   * @param data 要追加的文本。
   * @returns 追加完成后兑现。
   */
  append(path: string, data: string): Promise<void>;
  /**
   * 判断路径是否存在。任何读取异常都视为不存在，不抛错。
   * @param path 要检查的绝对路径。
   * @returns 存在返回 true，否则 false。
   */
  exists(path: string): Promise<boolean>;
  /**
   * 列出目录内容；隐藏文件（`.` 开头）会被跳过。
   * @param path 目录绝对路径。
   * @returns 目录项列表，含名称、完整路径、类型、大小与修改时间。
   * @throws {@link HostError} `E_NOT_FOUND` 目录不存在。
   */
  list(path: string): Promise<FsEntry[]>;
  /**
   * 读取单个文件或目录的元信息。
   * @param path 目标绝对路径。
   * @returns 目标项的元信息。
   * @throws {@link HostError} `E_NOT_FOUND` 路径不存在。
   */
  stat(path: string): Promise<FsEntry>;
  /**
   * 创建目录及其所有父目录（等价于 `mkdir -p`）；已存在时无副作用。
   * @param path 要创建的目录绝对路径。
   * @returns 创建完成后兑现。
   */
  mkdir(path: string): Promise<void>;
  /**
   * 删除文件或目录。
   * @param path 要删除的绝对路径。
   * @param opts 删除选项。
   * @param opts.recursive 为 true 时递归删除整棵目录树；删非空目录必须传 true。
   * @returns 删除完成后兑现。
   * @throws {@link HostError} `E_CONFLICT` 目录非空但未开启 recursive；`E_NOT_FOUND` 路径不存在。
   */
  remove(path: string, opts?: { recursive?: boolean }): Promise<void>;
  /**
   * 复制文件到目标路径（不复制目录）。
   * @param from 源文件绝对路径。
   * @param to 目标文件绝对路径。
   * @returns 复制完成后兑现。
   */
  copy(from: string, to: string): Promise<void>;
  /**
   * 移动或重命名文件；目标父目录不存在时自动创建。
   * @param from 源绝对路径。
   * @param to 目标绝对路径。
   * @returns 移动完成后兑现。
   */
  move(from: string, to: string): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────────────
// store / db / secrets — 持久化（按插件 id 隔离）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 插件私有的键值存储。不同插件之间数据完全隔离，插件无需关心隔离细节。
 *
 * 适合配置项、小体积状态；结构化数据请用 {@link DbAPI}，敏感数据请用 {@link SecretsAPI}。
 *
 * @example
 * ```ts
 * await qingqi.store.set("lastCount", 42);
 * const count = await qingqi.store.get<number>("lastCount"); // 42
 * await qingqi.store.remove("lastCount");
 * ```
 */
export interface StoreAPI {
  /**
   * 读取一个键。
   * @typeParam T 期望的值类型；读取时不校验，请自行保证类型正确。
   * @param key 键名。
   * @returns 已存的值；不存在返回 `null`。
   */
  get<T = unknown>(key: string): Promise<T | null>;
  /**
   * 写入一个键（覆盖旧值）。值会被 JSON 序列化。
   * @param key 键名。
   * @param value 任意可序列化值。
   * @returns 写入完成后兑现。
   */
  set(key: string, value: unknown): Promise<void>;
  /**
   * 删除一个键；不存在时无副作用。
   * @param key 要删除的键名。
   * @returns 删除完成后兑现。
   */
  remove(key: string): Promise<void>;
  /**
   * 列出当前插件的所有键。
   * @returns 键名数组，顺序不保证。
   */
  keys(): Promise<string[]>;
  /**
   * 清空当前插件的全部键值。
   * @returns 清空完成后兑现。
   */
  clear(): Promise<void>;
}

/** SQL 写操作的结果。 */
export interface DbRunResult {
  /** 受影响的行数。 */
  changes: number;
  /** 最后插入行的 id；无插入时为 0。 */
  lastInsertId: number;
}

/**
 * 轻量对象集合：把 JSON 文档存进一张自动创建的 SQLite 表。
 *
 * 通过 `qingqi.db.collection<T>(name)` 获得。查询在内存中过滤，
 * 适合中小数据量（数千条以内）；更大请直接使用 {@link DbAPI.query} 写 SQL。
 *
 * @example
 * ```ts
 * type Note = { title: string; done: boolean };
 * const notes = qingqi.db.collection<Note>("notes");
 * await notes.insert({ title: "买牛奶", done: false });
 * const todo = await notes.find({ done: false }, { limit: 10 });
 * await notes.update({ title: "买牛奶" }, { done: true });
 * ```
 */
export interface DbCollection<T extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * 插入一个文档。
   * @param doc 要插入的对象，会被 JSON 序列化后存入表里。
   * @returns 写操作结果（影响行数与自增 id）。
   */
  insert(doc: T): Promise<DbRunResult>;
  /**
   * 在一个事务里批量插入多个文档；任一失败则整体回滚。
   * @param docs 要插入的对象数组。
   * @returns 写操作结果。
   */
  insertMany(docs: T[]): Promise<DbRunResult>;
  /**
   * 查询文档：先按条件做相等过滤，再排序与分页。
   * @param where 精确匹配条件（字段值相等）；省略时返回全部。
   * @param opts 查询选项。
   * @param opts.limit 最多返回条数。
   * @param opts.offset 跳过的条数。
   * @param opts.sort 排序字段名。
   * @param opts.desc 为 true 时降序。
   * @returns 符合条件的文档数组。
   */
  find(
    where?: Partial<T>,
    opts?: { limit?: number; offset?: number; sort?: keyof T; desc?: boolean }
  ): Promise<T[]>;
  /**
   * 按条件更新文档，patch 与原文档浅合并。
   * @param where 精确匹配条件。
   * @param patch 要覆盖的字段。
   * @returns 写操作结果，changes 为实际更新的文档数。
   */
  update(where: Partial<T>, patch: Partial<T>): Promise<DbRunResult>;
  /**
   * 按条件删除文档。
   * @param where 精确匹配条件。
   * @returns 写操作结果。
   */
  remove(where: Partial<T>): Promise<DbRunResult>;
  /**
   * 统计符合条件的文档数。
   * @param where 精确匹配条件；省略时统计全部。
   * @returns 文档数量。
   */
  count(where?: Partial<T>): Promise<number>;
  /**
   * 清空集合中的所有文档。
   * @returns 清空完成后兑现。
   */
  clear(): Promise<void>;
}

/**
 * 插件私有的 SQLite 数据库（每个插件一个独立文件）。
 *
 * 同时提供两套用法：原始 SQL（run/query/exec）与对象集合（collection）。
 * 内部的插件隔离与表名前缀由宿主处理，插件不应自行拼插件 id。
 *
 * @example
 * ```ts
 * await qingqi.db.exec("CREATE TABLE IF NOT EXISTS tags (name TEXT)");
 * await qingqi.db.run("INSERT INTO tags (name) VALUES (?)", ["工作"]);
 * const rows = await qingqi.db.query<{ name: string }>("SELECT name FROM tags");
 * ```
 */
export interface DbAPI {
  /**
   * 执行一条写 SQL（INSERT / UPDATE / DELETE）。
   * @param sql 带 `?` 占位符的 SQL 语句。
   * @param params 按顺序绑定的参数，省略时为空数组。
   * @returns 写操作结果。
   */
  run(sql: string, params?: unknown[]): Promise<DbRunResult>;
  /**
   * 执行一条查询 SQL。
   * @typeParam T 期望的行对象类型。
   * @param sql 带 `?` 占位符的 SELECT 语句。
   * @param params 按顺序绑定的参数。
   * @returns 行对象数组；无匹配时为空数组。
   */
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /**
   * 执行一条建表或改表语句，不返回结果。
   * @param sql 要执行的 DDL 语句。
   * @returns 执行完成后兑现。
   */
  exec(sql: string): Promise<void>;
  /**
   * 在单个事务中执行多条写操作，任一条失败则整体回滚。
   * @param fn 同步回调，接收只含 `run(sql, params)` 的事务句柄。
   * @returns 全部语句提交后兑现。
   */
  transaction(fn: (tx: { run: (sql: string, params?: unknown[]) => void }) => void): Promise<void>;
  /**
   * 执行版本化迁移：宿主记住当前 schema 版本，只有 `version` 更大时才执行 `sql`。
   * 重复调用同一版本或更早版本不会再次执行。
   * @param version 目标 schema 版本，必须是正整数。
   * @param sql 该版本要执行的建表/改表语句。
   * @returns 迁移完成后兑现。
   * @throws {@link HostError} `E_INVALID` 版本号不合法。
   */
  migrate(version: number, sql: string): Promise<void>;
  /**
   * 获取一个命名集合；表不存在时自动创建。
   * @typeParam T 集合中文档的类型。
   * @param name 集合名，宿主会加插件前缀避免冲突。
   * @returns 该集合的增删改查句柄。
   */
  collection<T extends Record<string, unknown> = Record<string, unknown>>(name: string): DbCollection<T>;
}

/**
 * 插件私有的密钥存储。值以明文写入宿主管理的受限权限文件，不应存进 store。
 *
 * @example
 * ```ts
 * await qingqi.secrets.set("apiKey", "sk-...");
 * const key = await qingqi.secrets.get("apiKey");
 * if (!key) showTip("请先配置 API Key");
 * ```
 */
export interface SecretsAPI {
  /**
   * 读取密钥。
   * @param key 密钥名。
   * @returns 密钥值；不存在返回 `null`。
   */
  get(key: string): Promise<string | null>;
  /**
   * 写入或覆盖密钥。
   * @param key 密钥名。
   * @param value 密钥值。
   * @returns 写入完成后兑现。
   */
  set(key: string, value: string): Promise<void>;
  /**
   * 删除密钥。
   * @param key 密钥名。
   * @returns 删除完成后兑现。
   */
  remove(key: string): Promise<void>;
  /**
   * 列出当前插件的所有密钥名，不含值。
   * @returns 密钥名数组。
   */
  list(): Promise<string[]>;
}

// ─────────────────────────────────────────────────────────────────────────────
// clipboard — 剪贴板
// ─────────────────────────────────────────────────────────────────────────────

/** 剪贴板/历史条目的内容类型。 */
export type ClipKind = "text" | "image" | "files" | "link" | "code";

/** 一条剪贴板历史记录。 */
export interface ClipRecord {
  /** 宿主分配的唯一 id。 */
  id: number;
  /** 内容类型。 */
  kind: ClipKind;
  /** 文本内容或图片/文件的路径表示。 */
  content: string;
  /** 是否置顶（置顶条目不会被自动清理）。 */
  pinned: boolean;
  /** 记录时间的毫秒时间戳。 */
  at: number;
  /** 来源插件 id 或 `"system"`。 */
  source: string;
  /** 图片落盘路径（kind 为 image 时存在）。 */
  imagePath?: string;
  /** 文件路径列表（kind 为 files 时存在）。 */
  files?: string[];
}

/** 剪贴板历史查询选项。 */
export interface ClipQueryOptions {
  /** 按类型过滤；`"pinned"` 只看置顶，`"all"` 不过滤。 */
  kind?: ClipKind | "all" | "pinned";
  /** 文本包含匹配。 */
  text?: string;
  /** 最多返回条数。 */
  limit?: number;
  /** 跳过条数。 */
  offset?: number;
}

/**
 * 剪贴板历史的增删改查。数据宿主全局共享，按时间倒序返回。
 *
 * @example
 * ```ts
 * const recent = await qingqi.clipboard.history.query({ limit: 20 });
 * await qingqi.clipboard.history.pin(recent[0].id, true);
 * const off = qingqi.clipboard.history.onChange(() => refresh());
 * // 插件停用时记得 off()
 * ```
 */
export interface ClipboardHistoryAPI {
  /**
   * 查询历史，按置顶优先、时间倒序返回。
   * @param opts 过滤与分页选项；省略时返回最近 500 条。
   * @returns 符合条件的记录数组。
   */
  query(opts?: ClipQueryOptions): Promise<ClipRecord[]>;
  /**
   * 统计历史条数。
   * @param kind 类型过滤；`"pinned"` 只数置顶，`"all"` 数全部。
   * @returns 记录数量。
   */
  count(kind?: ClipKind | "all" | "pinned"): Promise<number>;
  /**
   * 按 id 读取一条记录。
   * @param id 记录 id。
   * @returns 记录对象；不存在返回 `null`。
   */
  get(id: number): Promise<ClipRecord | null>;
  /**
   * 手动添加一条记录。
   * @param record 记录内容，`id` 由宿主分配、`at` 省略时取当前时间。
   * @returns 新记录的 id。
   */
  add(record: Omit<ClipRecord, "id" | "at"> & { at?: number }): Promise<number>;
  /**
   * 设置或取消置顶。
   * @param id 记录 id。
   * @param pinned true 置顶，false 取消。
   * @returns 操作完成后兑现。
   */
  pin(id: number, pinned: boolean): Promise<void>;
  /**
   * 删除一条记录。
   * @param id 记录 id。
   * @returns 删除完成后兑现。
   */
  remove(id: number): Promise<void>;
  /**
   * 清空历史。
   * @param opts 清空选项。
   * @param opts.keepPinned 为 true 时保留置顶条目。
   * @returns 实际删除的条数。
   */
  clear(opts?: { keepPinned?: boolean }): Promise<number>;
  /**
   * 立即从系统剪贴板抓取一次并入库。
   * @returns 抓取到的记录；剪贴板无内容返回 `null`。
   */
  capture(): Promise<ClipRecord | null>;
  /**
   * 订阅历史变化（新增、置顶、删除、清空）。
   * @param cb 变化时调用的回调。
   * @returns 取消订阅函数，插件停用时调用。
   */
  onChange(cb: () => void): Dispose;
}

/**
 * 系统剪贴板读写与历史。
 *
 * 写入文本会自动标记为「已见」，避免宿主再将它当作新内容重复入库。
 *
 * @example
 * ```ts
 * const text = await qingqi.clipboard.readText();
 * await qingqi.clipboard.writeText(text.toUpperCase());
 * const files = await qingqi.clipboard.readFiles();
 * ```
 */
export interface ClipboardAPI {
  /**
   * 读取纯文本。
   * @returns 剪贴板文本；为空返回空串。
   */
  readText(): Promise<string>;
  /**
   * 写入纯文本，并标记为「已见」避免重复入库。
   * @param text 要写入的文本。
   * @returns 写入完成后兑现。
   * @throws {@link HostError} `E_PERMISSION` 系统拒绝写入。
   */
  writeText(text: string): Promise<void>;
  /**
   * 读取剪贴板中的图片。
   * @returns 图片 data URL 与宽高；无图片返回 `null`。
   */
  readImage(): Promise<{ url: string; width: number; height: number } | null>;
  /**
   * 写入图片。
   * @param src 图片的 data URL 或本地文件路径。
   * @returns 写入完成后兑现。
   */
  writeImage(src: string): Promise<void>;
  /**
   * 读取剪贴板中的文件路径列表。
   * @returns 已解码为本地路径的字符串数组。
   */
  readFiles(): Promise<string[]>;
  /** 剪贴板历史子 API，见 {@link ClipboardHistoryAPI}。 */
  history: ClipboardHistoryAPI;
}

// ─────────────────────────────────────────────────────────────────────────────
// data — 纯数据处理（无副作用、无需权限）
// ─────────────────────────────────────────────────────────────────────────────

/** JSON 校验/解析失败的定位信息。 */
export interface JsonErrorInfo {
  /** 错误描述。 */
  message: string;
  /** 出错行号（从 1 开始）。 */
  line: number;
  /** 出错列号（从 1 开始）。 */
  column: number;
  /** 出错阶段：`"parse"` 解析 / `"query"` 查询。 */
  phase: string;
}

/** JSON 校验结果。校验失败不抛错，而是返回结构化的错误信息。 */
export interface JsonValidation {
  /** 是否为合法 JSON。 */
  valid: boolean;
  /** 失败时的定位信息；成功时为 `undefined`。 */
  error?: JsonErrorInfo;
}

/** JSON 处理结果的统计信息。 */
export interface JsonStats {
  /** 字符数。 */
  charCount: number;
  /** 行数。 */
  lineCount: number;
  /** 顶层类型：`object` / `array` / `string` 等。 */
  kind: string;
  /** 序列化后的字节数。 */
  size: number;
  /** 最大嵌套深度。 */
  depth: number;
}

/** JSON 处理模式。 */
export type JsonOp = "format" | "compact" | "validate" | "query";

/**
 * 一次 JSON 处理的完整结果。
 *
 * 与 `format` / `compact` / `query` 只返回文本不同，这里同时给出命中项数、
 * 统计信息与错误位置，适合界面上要显示「命中 N 项」「第 X 行第 Y 列」的场景。
 */
export interface JsonRunResult {
  /** 处理后的文本；出错时为空串。 */
  output: string;
  /** 命中项数：结果为数组时是元素个数，单值为 1，出错为 0。 */
  matches: number;
  /** 面向用户的状态文案，如「格式化完成」「查询完成」。 */
  status: string;
  /** 统计信息；出错时为 `undefined`。 */
  stats?: JsonStats;
  /** 错误位置；成功时为 `undefined`。 */
  error?: JsonErrorInfo;
}

/** 时间戳解析结果。 */
export interface TimestampInfo {
  /** 毫秒时间戳。 */
  ms: number;
  /** ISO 8601 字符串。 */
  iso: string;
  /** 本地化时间字符串。 */
  local: string;
}

/**
 * 纯数据处理工具：JSON、base64、时间戳。
 *
 * 全部为同步或纯计算，无文件/网络副作用。适合在插件里做格式转换与校验。
 *
 * @example
 * ```ts
 * const pretty = qingqi.data.json.format('{"a":1}');
 * const ok = qingqi.data.json.validate(pretty);
 * const token = qingqi.data.base64.encode("QingQi");
 * const parsed = qingqi.data.timestamp.parse(1700000000);
 * ```
 */
export interface DataAPI {
  /** JSON 处理子 API。 */
  json: {
    /**
     * 格式化（美化）JSON，由 Rust 原生层完成。
     * @param input 合法 JSON 文本。
     * @returns 带缩进的多行 JSON 文本。
     * @throws {@link HostError} `E_INVALID` 输入不是合法 JSON。
     */
    format(input: string): string;
    /**
     * 压缩为单行 JSON。
     * @param input 合法 JSON 文本。
     * @returns 无多余空白的单行 JSON。
     * @throws {@link HostError} `E_INVALID` 输入不是合法 JSON。
     */
    compact(input: string): string;
    /**
     * 校验 JSON 是否合法。这是唯一「失败不抛错」的 JSON 方法，因为校验结果本身就是数据。
     * @param input 待校验文本。
     * @returns 校验结果；失败时含错误位置信息。
     */
    validate(input: string): JsonValidation;
    /**
     * 用类 JSONPath 表达式提取字段。
     * @param input JSON 文本。
     * @param query 查询表达式，如 `$.users[0].name`。
     * @returns 查询结果的 JSON 文本。
     * @throws {@link HostError} `E_INVALID` JSON 非法或表达式无匹配。
     */
    query(input: string, query: string): string;
    /**
     * 一次处理并返回完整结果（输出 + 命中数 + 统计 + 错误位置）。
     *
     * 查询支持点号、下标与递归下降：`$.items[0].sku`、`$..sku`。
     * 校验模式下不抛错，错误位置通过 `error` 返回，便于就地标红。
     *
     * @param input JSON 文本。
     * @param query 查询表达式；非 query 模式传空串。
     * @param mode 处理模式。
     * @returns 输出文本、命中项数、统计与错误位置。
     *
     * @example
     * ```ts
     * const r = qingqi.data.json.run(source, "$.items[*]", "query");
     * if (r.error) console.log(`${r.error.message} @ ${r.error.line}:${r.error.column}`);
     * else console.log(`${r.matches} 项`, r.output);
     * ```
     */
    run(input: string, query: string, mode: JsonOp): JsonRunResult;
  };
  /** UTF-8 与 base64 互转子 API，由 Rust 原生层完成。 */
  base64: {
    /**
     * 把 UTF-8 文本编码为 base64。
     * @param text 任意 UTF-8 文本。
     * @returns base64 字符串。
     */
    encode(text: string): string;
    /**
     * 把 base64 解码为 UTF-8 文本。
     * @param text base64 字符串。
     * @returns 解码后的文本；非法输入返回空串。
     */
    decode(text: string): string;
  };
  /** 时间戳与日期互转。 */
  timestamp: {
    /**
     * 获取当前毫秒时间戳。
     * @returns Unix 毫秒时间戳。
     */
    now(): number;
    /**
     * 解析秒/毫秒时间戳或日期字符串。
     * @param value 纯数字时间戳或可被 `Date.parse` 识别的日期字符串。
     * @returns 解析结果；无法识别返回 `null`。
     */
    parse(value: string | number): TimestampInfo | null;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// media — 图片与二维码
// ─────────────────────────────────────────────────────────────────────────────

/** 图片压缩选项。 */
export interface ImageCompressOptions {
  /** 输出格式，默认 `"webp"`。 */
  format?: "png" | "jpeg" | "webp";
  /** 质量 0–100，默认 80；png 忽略此项。 */
  quality?: number;
  /** 是否保留透明通道，默认 true。 */
  keepAlpha?: boolean;
  /** 最大边长（像素），0 表示不限制。默认 0。 */
  maxDimension?: number;
}

/** 图片压缩结果。 */
export interface CompressedImage {
  /** 压缩后图片的 data URL。 */
  data: string;
  /** 输出宽度（像素）。 */
  width: number;
  /** 输出高度（像素）。 */
  height: number;
  /** 输出字节数。 */
  bytes: number;
  /** 原始字节数。 */
  originalBytes: number;
}

/** 按文件压缩的结果：输出文件路径与体积对比。 */
export interface CompressedFile {
  /** 输出文件的绝对路径。 */
  path: string;
  /** 输出宽度（像素）。 */
  width: number;
  /** 输出高度（像素）。 */
  height: number;
  /** 输出字节数。 */
  bytes: number;
  /** 原始字节数。 */
  originalBytes: number;
}

/** 图片探测结果：只读头部，不解码像素。 */
export interface ImageProbe {
  /** 宽（像素）；读取失败为 0。 */
  width: number;
  /** 高（像素）；读取失败为 0。 */
  height: number;
  /** 文件字节数。 */
  bytes: number;
  /** 识别出的格式，如 `"png"`。 */
  format: string;
}

/** 二维码纠错等级。等级越高越抗遮挡，但密度也越大。 */
export type QrErrorCorrection = "L" | "M" | "Q" | "H";

/** 二维码矩阵（生成结果）。 */
export interface QrMatrix {
  /** 矩阵边长（模块数）。 */
  size: number;
  /** 逐行字符串，`"1"` 表示黑块、`"0"` 表示白块。 */
  rows: string[];
}

/** 二维码 PNG 结果。 */
export interface QrPng {
  /** PNG 图片的 data URL。 */
  data: string;
  /** 图片边长（像素）。 */
  size: number;
}

/** 二维码落盘结果（`media.qr.savePng`）。 */
export interface QrSaved extends QrPng {
  /** 写入的 PNG 绝对路径。 */
  path: string;
}

/**
 * 图片与二维码处理。
 *
 * 所有失败都抛 {@link HostError}，不再通过结果里的 `error` 字段传递。
 *
 * @example
 * ```ts
 * const matrix = await qingqi.media.qr.generate("https://qingqi.app");
 * const png = await qingqi.media.qr.png("你好", { size: 256 });
 * const image = await qingqi.media.image.compress(png.data, { quality: 70 });
 * ```
 */
export interface MediaAPI {
  /** 图片处理子 API。 */
  image: {
    /**
     * 压缩图片，由 Rust 原生层真实解码与重编码。
     * @param data 源图片的 data URL 或本地路径。
     * @param opts 压缩选项；省略时取默认值。
     * @returns 压缩后的 data URL 及宽高、字节数。
     * @throws {@link HostError} `E_INVALID` 图片格式不支持或数据损坏。
     */
    compress(data: string, opts?: ImageCompressOptions): Promise<CompressedImage>;
    /**
     * 按文件压缩：读源文件、缩放重编码、写目标文件，全程在 Rust 内完成，
     * 不对 JS 搬运像素数据（批量处理几百张图时差别明显）。
     *
     * @param source 源文件绝对路径。
     * @param target 目标文件绝对路径；父目录不存在时自动创建。
     * @param opts 压缩选项；`format` 省略时按目标扩展名推断。
     * @returns 输出路径与体积对比。
     * @throws {@link HostError} `E_INVALID` 无法解码；`E_PERMISSION` 无法写入目标。
     *
     * @example
     * ```ts
     * const out = await qingqi.media.image.compressFile("/tmp/a.png", "/tmp/a.jpg", {
     *   format: "jpeg",
     *   quality: 80,
     *   maxDimension: 2048,
     * });
     * console.log(`${out.bytes} / ${out.originalBytes}`);
     * ```
     */
    compressFile(source: string, target: string, opts?: ImageCompressOptions): Promise<CompressedFile>;
    /**
     * 读图片头部信息（尺寸 / 字节数 / 格式）。
     * @param path 图片文件绝对路径。
     * @throws {@link HostError} `E_NOT_FOUND` 文件不存在或不是图片。
     */
    probe(path: string): Promise<ImageProbe>;
  };
  /** 二维码生成与识别子 API。 */
  qr: {
    /**
     * 生成二维码矩阵，适合自定义渲染。
     * @param text 要编码的文本。
     * @param ec 纠错等级，默认 `"M"`。
     * @returns 矩阵边长与逐行 0/1 字符串。
     * @throws {@link HostError} `E_INVALID` 文本为空或过长。
     */
    generate(text: string, ec?: QrErrorCorrection): Promise<QrMatrix>;
    /**
     * 生成二维码 PNG data URL。
     * @param text 要编码的文本。
     * @param opts 生成选项。
     * @param opts.ec 纠错等级，默认 `"M"`。
     * @param opts.size 图片边长，默认 320 像素。
     * @param opts.border 静默区宽度，默认 4 个模块。
     * @returns PNG 的 data URL 与边长。
     */
    png(
      text: string,
      opts?: { ec?: QrErrorCorrection; size?: number; border?: number }
    ): Promise<QrPng>;
    /**
     * 从图片中识别二维码。
     *
     * 输入可以是本地文件路径、`data:` URL 或裸 base64；插件按手头数据的形态直接传，
     * 不需要自己判断走哪条路。
     *
     * @param source 本地图片绝对路径、`data:` URL 或裸 base64。
     * @returns 解码出的文本。
     * @throws {@link HostError} `E_INVALID` 图片无法解码或没有识别到二维码；
     * `E_NOT_FOUND` 路径不存在。
     * @example
     * ```ts
     * const text = await qingqi.media.qr.decode("/Users/me/shot.png");
     * const same = await qingqi.media.qr.decode("data:image/png;base64,iVBORw0…");
     * ```
     */
    decode(source: string): Promise<string>;
    /**
     * 生成二维码并直接写成 PNG 文件，父目录不存在时自动创建。
     *
     * 与 {@link MediaAPI.qr.png} 的区别只在于落盘：编码仍由同一份 Rust 实现完成，
     * 所以预览图与磁盘文件完全一致。
     *
     * @param text 要编码的文本。
     * @param path 目标 PNG 绝对路径。
     * @param opts 生成选项。
     * @param opts.ec 纠错等级，默认 `"M"`。
     * @param opts.size 图片边长，默认 320 像素。
     * @param opts.border 静默区宽度，默认 4 个模块。
     * @returns 写入的文件路径、实际边长与 PNG 的 data URL。
     * @throws {@link HostError} `E_INVALID` 文本为空或过长；`E_PERMISSION` 无写入权限。
     * @example
     * ```ts
     * const saved = await qingqi.media.qr.savePng("https://qingqi.app", `${dir}/qr.png`, {
     *   size: 512,
     * });
     * console.log(saved.path, saved.size);
     * ```
     */
    savePng(
      text: string,
      path: string,
      opts?: { ec?: QrErrorCorrection; size?: number; border?: number }
    ): Promise<QrSaved>;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// net / proc — 网络与进程
// ─────────────────────────────────────────────────────────────────────────────

/** HTTP 响应。 */
export interface NetResponse {
  /** HTTP 状态码。 */
  status: number;
  /** 状态文本，如 `"OK"`。 */
  statusText: string;
  /** 响应头（小写键）。 */
  headers: Record<string, string>;
  /** 响应体文本。 */
  body: string;
  /** 耗时（毫秒）。 */
  timeMs: number;
  /** 响应体字节数。 */
  size: number;
}

/** HTTP 请求选项。 */
export interface NetRequestOptions {
  /** 完整 URL。 */
  url: string;
  /** HTTP 方法，默认 `"GET"`。 */
  method?: string;
  /** 请求头。 */
  headers?: Record<string, string>;
  /** 请求体文本。 */
  body?: string;
  /** 超时毫秒数，默认 30000。 */
  timeoutMs?: number;
}

/**
 * HTTP 客户端。4xx/5xx 是正常响应（读 status 判断），网络层失败才抛错。
 *
 * @example
 * ```ts
 * const res = await qingqi.net.request({ url: "https://api.example.com/ping" });
 * if (res.status === 200) showTip(res.body);
 * ```
 */
export interface NetAPI {
  /**
   * 发起一次 HTTP 请求。
   * @param opts 请求选项，含 URL、方法、请求头、请求体与超时。
   * @returns HTTP 响应；4xx/5xx 也是正常返回，读 `status` 判断。
   * @throws {@link HostError} `E_INVALID` URL 为空；`E_NETWORK` 连接失败；`E_TIMEOUT` 超时。
   */
  request(opts: NetRequestOptions): Promise<NetResponse>;
}

/** 进程运行选项。 */
export interface RunOptions {
  /** 工作目录；缺省继承宿主。 */
  cwd?: string;
  /** 超时毫秒数。run 默认 30000；spawn 默认不超时。 */
  timeoutMs?: number;
  /** 附加环境变量。 */
  env?: Record<string, string>;
}

/** 一次进程运行的输出。 */
export interface ProcessResult {
  /** 退出码；被信号终止时为 `null`。 */
  code: number | null;
  /** 标准输出。 */
  stdout: string;
  /** 标准错误。 */
  stderr: string;
}

/** 长驻子进程句柄。 */
export interface SpawnHandle {
  /** 子进程 id。 */
  readonly pid: number;
  /**
   * 订阅 stdout/stderr 输出。
   * @param event 事件类型，`"stdout"` 或 `"stderr"`。
   * @param cb 收到文本行（或数据块）时调用。
   * @returns 无返回值。
   */
  on(event: "stdout" | "stderr", cb: (text: string) => void): void;
  /**
   * 订阅退出事件。
   * @param event 固定为 `"exit"`。
   * @param cb 进程退出时调用，带退出码或信号。
   * @returns 无返回值。
   */
  on(event: "exit", cb: (result: { code?: number | null; signal?: string | null }) => void): void;
  /**
   * 向 stdin 写入文本，需 spawn 时传 `opts.stdin = "pipe"`。
   * @param text 要写入的文本。
   * @returns 无返回值。
   */
  write(text: string): void;
  /**
   * 关闭 stdin，通知子进程输入结束。
   * @returns 无返回值。
   */
  end(): void;
  /**
   * 终止子进程。
   * @returns 无返回值。
   */
  kill(): void;
}

/**
 * 进程执行。命令必须出现在宿主 `nsh.json` 的 capabilities 里，否则被拒绝。
 *
 * @example
 * ```ts
 * const result = await qingqi.proc.run("git", ["status", "--short"]);
 * const git = qingqi.proc.which("git");
 * const child = qingqi.proc.spawn("tail", ["-f", "/tmp/log"], { stdin: "null" });
 * child.on("stdout", (line) => console.log(line));
 * ```
 */
export interface ProcAPI {
  /**
   * 运行命令并等待结束，由 Rust 原生层执行。
   * @param cmd 命令名，必须在宿主 `nsh.json` 的允许列表里。
   * @param args 参数数组，省略时为空。
   * @param opts 工作目录、超时与附加环境变量。
   * @returns 退出码、标准输出与标准错误。
   * @throws {@link HostError} `E_INVALID` 命令为空；`E_NOT_FOUND` 命令不存在；`E_TIMEOUT` 超时。
   */
  run(cmd: string, args?: string[], opts?: RunOptions): Promise<ProcessResult>;
  /**
   * 启动长驻进程，通过事件读取输出。
   * @param cmd 命令名，必须在宿主允许列表里。
   * @param args 参数数组。
   * @param opts 运行选项。
   * @param opts.stdin `"pipe"` 允许 write，默认 `"null"`。
   * @param opts.lines 为 true 时按行回调，默认 true。
   * @returns 长驻进程句柄。
   * @throws {@link HostError} `E_NOT_FOUND` 命令无法启动。
   */
  spawn(
    cmd: string,
    args?: string[],
    opts?: RunOptions & { stdin?: "pipe" | "null"; lines?: boolean }
  ): SpawnHandle;
  /**
   * 查找命令的可执行文件路径。
   * @param cmd 命令名。
   * @returns 绝对路径；找不到返回 `null`。
   */
  which(cmd: string): Promise<string | null>;
}

// ─────────────────────────────────────────────────────────────────────────────
// ui — 窗口形态与系统通知
// ─────────────────────────────────────────────────────────────────────────────

/** 插件当前的显示形态。`"none"` 表示当前会话已结束或未激活。 */
export type PluginForm = "inline" | "window" | "background" | "none";

/**
 * 插件的窗口形态与标题栏状态。
 *
 * 内联画布与独立窗口可以互相转换；插件通过这里查询当前形态并主动切换。
 *
 * @example
 * ```ts
 * qingqi.window.setStatus("正在同步…");
 * if (qingqi.window.current() === "inline") await qingqi.window.detach();
 * ```
 */
export interface WindowAPI {
  /**
   * 从启动器内联画布分离为独立窗口。
   * @param opts 独立窗口初始尺寸。
   * @param opts.width 初始宽度。
   * @param opts.height 初始高度。
   * @returns 窗口创建完成后兑现。
   */
  detach(opts?: { width?: number; height?: number }): Promise<void>;
  /**
   * 把独立窗口归并回启动器内联画布。
   * @returns 归并完成后兑现。
   */
  attach(): Promise<void>;
  /**
   * 关闭当前插件窗口或会话。
   * @returns 关闭完成后兑现。
   */
  close(): Promise<void>;
  /**
   * 设置内联画布高度。
   * @param height 目标高度，有效范围 180–900 像素。
   * @returns 无返回值。
   */
  setHeight(height: number): void;
  /**
   * 在标题栏右侧写一行状态文案，如 `"2 块屏幕 · macOS 15.2"`。
   * @param text 要显示的状态文案；传空串清除。
   * @returns 无返回值。
   */
  setStatus(text: string): void;
  /**
   * 查询插件当前显示形态。
   * @returns `"inline"` / `"window"` / `"background"` / `"none"`。
   */
  current(): PluginForm;
}

/** 系统通知选项。 */
export interface NotifyOptions {
  /** 通知标题。 */
  title: string;
  /** 通知正文。 */
  body?: string;
  /** 用于更新同一条通知的稳定 id；缺省时自动生成。 */
  id?: string;
}

/**
 * 系统通知。失败抛 {@link HostError}，成功无返回值。
 *
 * @example
 * ```ts
 * await qingqi.notify.show({ id: "sync-done", title: "同步完成", body: "共 12 项" });
 * ```
 */
export interface NotifyAPI {
  /**
   * 显示一条系统通知。
   * @param opts 通知标题、正文与稳定 id。
   * @returns 通知提交后兑现。
   * @throws {@link HostError} `E_PERMISSION` 系统拒绝通知权限。
   */
  show(opts: NotifyOptions): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────────────
// commands / settings / events / hotkey / tray / i18n — 宿主集成
// ─────────────────────────────────────────────────────────────────────────────

/** 一个可被搜索到的功能入口。 */
export interface FeatureDescriptor {
  /** 功能 id，插件内唯一；对应 template 的键。 */
  id: string;
  /** 展示标题。 */
  title: string;
  /** 副标题/说明。 */
  description?: string;
  /** 搜索关键词（参与评分）。 */
  keywords?: string[];
  /** 精确触发命令。 */
  cmds?: string[];
  /** 输入源匹配规则：命中时加权。 */
  recommendMatchers?: { kind?: string; regex?: string; weight?: number }[];
  /** 基础权重，越大越靠前。 */
  weight?: number;
}

/** 目录里的一条命令（带宿主补充的插件信息）。 */
export interface CommandDescriptor extends FeatureDescriptor {
  /** 该命令的触发前缀。 */
  prefixes?: string[];
  /** 所属插件 id。 */
  pluginId: string;
  /** 所属插件名。 */
  pluginName: string;
  /** 图标名。 */
  icon?: string;
  /** 激活后的默认形态。 */
  mode: "inline" | "window";
}

/**
 * 命令注册与跨插件调用。
 *
 * 插件通常只需在 manifest 里声明 features；运行时注册适合动态生成的命令。
 *
 * @example
 * ```ts
 * const off = qingqi.commands.register([
 *   { id: "copy-link", title: "复制链接", cmds: ["复制链接"] },
 * ]);
 * const all = await qingqi.commands.list();
 * ```
 */
export interface CommandsAPI {
  /**
   * 注册动态命令。
   * @param features 要注册的功能描述数组。
   * @returns 注销函数，调用后这些命令从目录中移除。
   */
  register(features: FeatureDescriptor[]): Dispose;
  /**
   * 触发另一个插件的功能。
   * @param pluginId 目标插件 id。
   * @param featureId 目标功能 id。
   * @param input 传给功能的输入文本，省略时为空。
   * @returns 功能执行完成后兑现。
   */
  invoke(pluginId: string, featureId: string, input?: string): Promise<void>;
  /**
   * 列出命令目录中的所有命令。
   * @returns 带插件信息的命令描述数组。
   */
  list(): Promise<CommandDescriptor[]>;
}

/**
 * 宿主偏好设置读写。与 {@link StoreAPI} 不同：这里是全局设置，跨插件共享。
 *
 * @example
 * ```ts
 * await qingqi.settings.set("themeMode", "dark");
 * const off = qingqi.settings.onChange((next) => applyTheme(next.themeMode));
 * ```
 */
export interface SettingsAPI {
  /**
   * 读取一个全局设置。
   * @typeParam T 期望的值类型。
   * @param key 设置键名。
   * @returns 设置值；不存在返回 `null`。
   */
  get<T = unknown>(key: string): Promise<T | null>;
  /**
   * 写入一个全局设置，所有插件立即可见。
   * @param key 设置键名。
   * @param value 任意可序列化值。
   * @returns 写入完成后兑现。
   */
  set(key: string, value: unknown): Promise<void>;
  /**
   * 读取全部设置的快照。
   * @returns 键值对象快照。
   */
  all(): Promise<Record<string, unknown>>;
  /**
   * 订阅设置变化。
   * @param cb 设置变化时调用，带最新完整快照。
   * @returns 取消订阅函数。
   */
  onChange(cb: (next: Record<string, unknown>) => void): Dispose;
}

/**
 * 插件间/pubsub 事件总线。topic 建议用反向域名，如 `"com.example.updated"`。
 *
 * @example
 * ```ts
 * const off = qingqi.events.on("com.example.updated", (payload) => refresh(payload));
 * qingqi.events.emit("com.example.updated", { id: 42 });
 * ```
 */
export interface EventsAPI {
  /**
   * 发布一个事件到总线。
   * @param topic 事件主题，建议用反向域名。
   * @param payload 事件载荷，省略时为空。
   * @returns 无返回值。
   */
  emit(topic: string, payload?: unknown): void;
  /**
   * 订阅一个事件主题。
   * @param topic 事件主题，建议用反向域名。
   * @param cb 收到事件时调用，带载荷。
   * @returns 取消订阅函数。
   */
  on(topic: string, cb: (payload: unknown) => void): Dispose;
}

/**
 * 全局快捷键。在宿主未聚焦时也能触发。
 *
 * @example
 * ```ts
 * const off = await qingqi.hotkey.register("alt+shift+p", () => showPanel());
 * // 插件停用时调用 off() 或 qingqi.hotkey.unregisterAll()
 * ```
 */
export interface HotkeyAPI {
  /**
   * 注册全局快捷键，宿主未聚焦时也能触发。
   * @param accelerator 按键组合，如 `"alt+shift+p"`。
   * @param cb 快捷键被按下时调用的回调。
   * @returns 取消注册的 {@link Dispose}。
   * @throws {@link HostError} `E_CONFLICT` 快捷键已被占用。
   */
  register(accelerator: string, cb: () => void): Promise<Dispose>;
  /**
   * 注销当前插件注册的全部快捷键。
   * @returns 注销完成后兑现。
   */
  unregisterAll(): Promise<void>;
}

/**
 * 菜单栏托盘。托盘图标归宿主所有，插件只能追加菜单项。
 *
 * @example
 * ```ts
 * const off = qingqi.tray.contribute("com.example.sync", {
 *   label: "立即同步",
 *   onSelect: () => void sync(),
 * });
 * ```
 */
export interface TrayAPI {
  /**
   * 在菜单栏托盘追加一个菜单项。
   * @param id 插件内唯一 id，重复追加会覆盖旧项。
   * @param item 菜单项配置。
   * @param item.label 菜单项显示文案。
   * @param item.onSelect 用户点击时调用的回调。
   * @returns 移除该项的 {@link Dispose}。
   */
  contribute(id: string, item: { label: string; onSelect: () => void }): Dispose;
}

/**
 * 国际化：读取系统 locale，并按宿主当前语言翻译 key。
 * 翻译表来自应用的 `locales/` 目录；app 未提供翻译时回退到调用方给的 fallback。
 *
 * @example
 * ```ts
 * const lang = await qingqi.i18n.locale();
 * const title = qingqi.i18n.t("settings.title", "设置");
 * ```
 */
export interface I18nAPI {
  /**
   * 读取系统当前 locale。
   * @returns BCP 47 语言标签，如 `"zh-CN"`。
   */
  locale(): Promise<string>;
  /**
   * 翻译一个 key。命中翻译表时返回译文，否则返回 `fallback`，
   * `fallback` 也省略时返回 `key` 本身。
   * @param key 翻译键，如 `"settings.title"`。
   * @param fallback 未命中时的兜底文案。
   * @returns 当前语言下的译文或兜底文案。
   */
  t(key: string, fallback?: string): string;
}

// ─────────────────────────────────────────────────────────────────────────────
// engines — 高级能力后端（内置插件专用，普通插件请优先用上面的基础能力）
// ─────────────────────────────────────────────────────────────────────────────

/** 引擎进程事件（进度、连接状态等）。 */
export interface EngineEvent {
  /** 事件类型，如 `"download.progress"`、`"display.changed"`。 */
  type: string;
  /** 会话 id（多会话引擎使用）。 */
  sessionId?: string;
  /** 事件载荷，结构由事件类型决定。 */
  payload: unknown;
}

/** 下载任务。 */
export interface DownloadTask {
  /** 任务 id。 */
  id: string;
  /** 源 URL。 */
  url: string;
  /** 目标绝对路径。 */
  file: string;
  /** 文件名。 */
  name: string;
  /** 总字节数，未知时为 0。 */
  total: number;
  /** 已接收字节数。 */
  received: number;
  /** 任务状态。 */
  status: "queued" | "downloading" | "paused" | "done" | "failed";
  /** 当前速度（字节/秒）。 */
  speed: number;
  /** 失败原因；成功时为空。 */
  error?: string;
  /** 创建时间的毫秒时间戳。 */
  createdAt: number;
  /** 优先级：高优先级会排在队列前面（设计稿 s09b）。 */
  priority?: "高" | "普通" | "低";
  /** 完成时间的毫秒时间戳。 */
  finishedAt?: number;
}

/** 显示器一种可选模式。 */
export interface DisplayMode {
  /** 传给 `apply` 的模式 id（`<屏 id>:<模式下标>`）。 */
  id: string;
  /** 展示文案，如 `"3840 × 2160 · HiDPI"`。 */
  label: string;
  /** 像素宽。 */
  width: number;
  /** 像素高。 */
  height: number;
  /** 渲染倍数，2 表示 HiDPI。 */
  scale: number;
  /** 是否 HiDPI。 */
  hidpi: boolean;
  /** 是否当前模式。 */
  current: boolean;
  /** 刷新率（Hz），系统不报时为 0。 */
  hz: number;
}

/** 一台在线显示器。 */
export interface DisplayScreen {
  /** 屏幕 id。 */
  id: string;
  /** 展示名。 */
  name: string;
  /** 是否内置屏。 */
  builtin: boolean;
  /** 像素宽。 */
  width: number;
  /** 像素高。 */
  height: number;
  /** 点宽。 */
  pointWidth: number;
  /** 点高。 */
  pointHeight: number;
  /** 渲染倍数。 */
  scale: number;
  /** 刷新率（Hz）。 */
  hz: number;
}

/** 显示器模式快照（用于回滚）。 */
export interface DisplaySnapshot {
  /** 快照 id。 */
  id: string;
  /** 快照时间的毫秒时间戳。 */
  at: number;
}

/** 一次抓包记录。 */
export interface CaptureEntry {
  /** 记录 id。 */
  id: number;
  /** HTTP 方法。 */
  method: string;
  /** 主机名。 */
  host: string;
  /** 请求路径。 */
  path: string;
  /** 响应状态码。 */
  status: number;
  /** 响应字节数。 */
  size: number;
  /** 耗时（毫秒）。 */
  timeMs: number;
  /** 协议（http/https）。 */
  scheme: string;
  /** 请求头原文。 */
  requestHeaders: string;
  /** 响应头原文。 */
  responseHeaders: string;
  /** 请求体原文。 */
  requestBody: string;
  /** 响应体原文。 */
  responseBody: string;
  /** 用户备注。 */
  note: string;
}

/** 抓包代理状态。 */
export interface CaptureStatus {
  /** 是否运行中。 */
  running: boolean;
  /** 监听端口。 */
  port: number;
  /** 已捕获条数。 */
  count: number;
  /** HTTPS 解密（MITM）是否开启。 */
  httpsDecrypt: boolean;
  /** 最近一次失败原因；正常时为空串。 */
  error: string;
}

/** 规则类型：直接回包 / 改目标地址 / 直接拒绝 / 挂起等人工处置。 */
export type CaptureRuleKind = "mock" | "rewrite" | "block" | "breakpoint";

/** 一条被断点挂起、等待处置的请求。 */
export interface CapturePending {
  /** 挂起 id，处置时回传。 */
  id: number;
  /** 命中的规则 id。 */
  ruleId: number;
  /** 请求方法。 */
  method: string;
  /** 完整 URL。 */
  url: string;
  /** 目标主机。 */
  host: string;
  /** 请求路径。 */
  path: string;
  /** 原始请求头。 */
  headers: string;
  /** 请求体预览（最多 4 KB）。 */
  body: string;
}

/** 处置挂起请求的方式：放行转发 / 直接中断 / 用自定义回包顶替。 */
export type CaptureDecision = "continue" | "abort" | "mock";

/** 一条抓包规则（设计稿 s06c）。 */
export interface CaptureRule {
  /** 规则 id，删除与启停时使用。 */
  id: number;
  /** 规则类型。 */
  kind: CaptureRuleKind;
  /** URL 匹配模式：`*` 或空表示全部，其余按子串 / 通配符匹配。 */
  pattern: string;
  /** 限定 HTTP 方法；空串表示任意方法。 */
  method: string;
  /** 是否启用；停用后不参与匹配。 */
  enabled: boolean;
  /** `mock` 回包状态码，0 表示 200。 */
  status: number;
  /** `mock` 回包内容。 */
  body: string;
  /** `rewrite` 的目标地址，可只写主机名也可写完整 URL。 */
  target: string;
  /** 已命中次数。 */
  hits: number;
}

/**
 * 新增规则时提交的内容：除 `kind` 外都可省略，省略取默认值。
 * @example
 * { kind: "block", pattern: "*adserver*" } // 拦截所有广告请求
 */
export interface CaptureRuleInput {
  /** 规则类型。 */
  kind: CaptureRuleKind;
  /** URL 匹配模式，默认 `*`（全部命中）。 */
  pattern?: string;
  /** 限定 HTTP 方法，默认空串（任意方法）。 */
  method?: string;
  /** `mock` 回包状态码，默认 200。 */
  status?: number;
  /** `mock` 回包内容，默认空串。 */
  body?: string;
  /** `rewrite` 目标地址，默认空串。 */
  target?: string;
}

/**
 * cURL 命令的解析结果（设计稿 s22）。
 * 由 Rust 侧 `Curl.parse` 产出，插件只做展示与导入。
 */
export interface ParsedCurl {
  /** HTTP 方法；命令里没写 `-X` 时按有无请求体推断 GET / POST。 */
  method: string;
  /** 完整目标地址。 */
  url: string;
  /** 路径部分（含查询串），用于「方法 + 路径」的确认文案。 */
  path: string;
  /** 请求头。 */
  headers: { key: string; value: string }[];
  /** 请求体原文；表单导入时为各字段拼成的 `k=v&k=v`。 */
  body: string;
  /** 请求体形态：`none` / `text` / `json` / `form` / `binary`。 */
  bodyMode: "none" | "text" | "json" | "form" | "binary";
  /** 鉴权方式：从 `Authorization` 头反推。 */
  authType: "none" | "basic" | "bearer";
  /** 鉴权值：basic 为 `user:pass` 或整条 Basic 头，bearer 为 token。 */
  authValue: string;
  /** Cookie 键值。 */
  cookies: { key: string; value: string }[];
  /** 命令里出现的 `{{变量}}` 名称，按出现顺序去重。 */
  variables: string[];
}

/** 远程连接会话。 */
export interface RemoteSession {
  /** 会话 id。 */
  id: string;
  /** 主机地址。 */
  host: string;
  /** 用户名。 */
  user: string;
  /** 端口。 */
  port: number;
  /** 连接状态。 */
  status: "connecting" | "connected" | "closed" | "failed";
  /** 失败原因（status 为 failed 时存在）。 */
  error?: string;
}

/** 建立远程连接的选项。 */
export interface RemoteConnectOptions {
  /** 会话 id；缺省自动生成。 */
  id?: string;
  /** 主机地址。 */
  host: string;
  /** 用户名。 */
  user: string;
  /** 端口，默认 22。 */
  port?: number;
  /** 密码（与 keyPath 二选一）。 */
  password?: string;
  /** 私钥路径（与 password 二选一）。 */
  keyPath?: string;
}

/**
 * 高级能力后端集合。
 *
 * ⚠️ 这些能力主要服务于QingQi的内置插件（下载管理器、外接屏优化、抓包、远程管理等），
 * 作为独立 helper 后端运行。普通插件应优先使用上层基础能力；使用本命名空间
 * 意味着依赖宿主的具体实现，升级时请关注 apiVersion。
 *
 * @example
 * ```ts
 * const task = await qingqi.engines.download.add({ url: "https://example.com/a.zip" });
 * const off = qingqi.engines.download.onProgress((t) => updateProgress(t.received / t.total));
 * await qingqi.engines.download.start(task.id);
 * ```
 */
export interface EnginesAPI {
  /** 下载引擎子 API。 */
  download: {
    /**
     * 新建下载任务。
     * @param opts 下载选项。
     * @param opts.url 源文件 URL。
     * @param opts.dir 保存目录，省略时取下载目录。
     * @param opts.name 保存文件名，省略时从 URL 推断。
     * @param opts.priority 队列优先级，省略时取设置里的默认优先级。
     * @returns 新建的任务对象。
     * @example
     * const task = await qingqi.engines.download.add({ url: "https://example.com/a.dmg", priority: "高" });
     * await qingqi.engines.download.start(task.id);
     */
    add(opts: { url: string; dir?: string; name?: string; priority?: "高" | "普通" | "低" }): Promise<DownloadTask>;
    /**
     * 开始或恢复下载。
     * @param id 任务 id。
     * @returns 启动完成后兑现。
     */
    start(id: string): Promise<void>;
    /**
     * 暂停下载。
     * @param id 任务 id。
     * @returns 暂停完成后兑现。
     */
    pause(id: string): Promise<void>;
    /**
     * 继续下载，语义等同 `start`，用于表达调用意图。
     * @param id 任务 id。
     * @returns 恢复完成后兑现。
     */
    resume(id: string): Promise<void>;
    /**
     * 删除任务。
     * @param id 任务 id。
     * @param opts 删除选项。
     * @param opts.deleteFile 为 true 时同时删除已下载文件。
     * @returns 删除完成后兑现。
     */
    remove(id: string, opts?: { deleteFile?: boolean }): Promise<void>;
    /**
     * 列出全部下载任务。
     * @returns 任务数组。
     */
    list(): Promise<DownloadTask[]>;
    /**
     * 订阅进度事件。
     * @param cb 进度更新时调用，带最新任务对象。
     * @returns 取消订阅函数。
     */
    onProgress(cb: (task: DownloadTask) => void): Dispose;
  };
  /** 显示优化引擎子 API。 */
  display: {
    /**
     * 列出在线显示器。
     * @returns 显示器数组，字段见 {@link DisplayScreen}。
     */
    screens(): DisplayScreen[];
    /**
     * 列出某台显示器的可选模式。
     * @param screenId 显示器 id；省略时取第一台。
     * @returns 模式数组。
     */
    list(screenId?: string): DisplayMode[];
    /**
     * 记录当前模式供回滚。
     * @returns 快照对象，保留给宿主内部使用。
     */
    snapshot(): DisplaySnapshot;
    /**
     * 切换显示模式；失败抛错。
     * @param modeId 模式 id，来自 `list()`。
     * @param revertInSecs 秒后未调用 `confirm()` 则自动回滚。
     * @returns 实际生效的回滚秒数。
     */
    apply(modeId: string, revertInSecs?: number): { revertInSecs: number };
    /**
     * 确认本次切换，取消自动回滚。
     * @returns 无返回值。
     */
    confirm(): void;
    /**
     * 立即回到切换前的模式。
     * @returns 无返回值。
     */
    restore(): void;
    /**
     * 订阅显示变化事件。
     * @param cb 收到 `display.changed` / `display.reverted` 时调用。
     * @returns 取消订阅函数。
     */
    onEvent(cb: (event: EngineEvent) => void): Dispose;
  };
  /** 系统代理引擎子 API。 */
  proxy: {
    /**
     * 查询当前代理状态。
     * @returns 是否启用、主机与端口。
     */
    status(): Promise<{ enabled: boolean; host: string; port: number }>;
    /**
     * 开启系统代理。
     * @param opts 代理选项。
     * @param opts.port 监听端口；省略时沿用上次配置。
     * @returns 代理启动后兑现。
     */
    enable(opts?: { port?: number }): Promise<void>;
    /**
     * 关闭系统代理。
     * @returns 关闭后兑现。
     */
    disable(): Promise<void>;
  };
  /** API 调试相关的解析能力子 API。 */
  api: {
    /**
     * 解析一段 cURL 命令，用于「cURL 导入」（设计稿 s22）。
     * @param command 粘贴的完整命令，可含换行续接符与任意引号风格。
     * @returns 结构化请求；缺 URL 等无法解析的情况抛 {@link HostError} `E_INVALID`。
     * @example
     * const parsed = await qingqi.engines.api.parseCurl(`curl -X POST 'https://a.com/v1/x' -d '{"a":1}'`);
     * console.log(parsed.method, parsed.path, parsed.headers.length);
     */
    parseCurl(command: string): Promise<ParsedCurl>;
  };
  /** HTTP 抓包引擎子 API。 */
  capture: {
    /**
     * 启动代理抓包。
     * @param port 监听端口，默认 8899。
     * @returns 运行状态。
     */
    start(port?: number): Promise<CaptureStatus>;
    /**
     * 停止抓包。
     * @returns 停止后的状态。
     */
    stop(): Promise<CaptureStatus>;
    /**
     * 查询运行状态。
     * @returns 当前状态。
     */
    status(): Promise<CaptureStatus>;
    /**
     * 列出捕获记录。
     * @returns 记录数组。
     */
    list(): Promise<CaptureEntry[]>;
    /**
     * 清空捕获记录。
     * @returns 清空完成后兑现。
     */
    clear(): Promise<void>;
    /**
     * 修改一条捕获记录的备注。
     * @param id 记录 id，来自 {@link CaptureEntry.id}。
     * @param note 新的备注文本；空串清除。
     * @returns 是否找到并修改了该记录。
     * @example
     * await qingqi.engines.capture.setNote(12, "待复现");
     */
    setNote(id: number, note: string): Promise<boolean>;
    /**
     * 列出全部抓包规则（按添加顺序）。
     * @returns 规则数组，字段见 {@link CaptureRule}。
     * @example
     * const rules = await qingqi.engines.capture.rules();
     * console.log(rules.length, rules.filter((r) => r.enabled).length);
     */
    rules(): Promise<CaptureRule[]>;
    /**
     * 新增一条抓包规则；新规则默认启用、命中数为 0。
     * @param rule 规则内容，`kind` 决定后续行为。
     * @returns 带分配好 `id` 的完整规则。
     * @example
     * const rule = await qingqi.engines.capture.addRule({
     *   kind: "mock",
     *   pattern: "/v1/orders",
     *   method: "GET",
     *   status: 200,
     *   body: '{"items":[]}',
     *   target: "",
     * });
     */
    addRule(rule: CaptureRuleInput): Promise<CaptureRule>;
    /**
     * 清空全部规则；被规则挂起的请求会立刻放行。
     * @returns 清空完成后兑现。
     */
    clearRules(): Promise<void>;
    /**
     * 删除一条规则。
     * @param id 规则 id，来自 {@link CaptureRule.id}。
     * @returns 删除完成后兑现。
     */
    removeRule(id: number): Promise<void>;
    /**
     * 启用或停用一条规则；停用后不再参与匹配。
     * @param id 规则 id。
     * @param enabled 为 true 时启用。
     * @returns 修改完成后兑现。
     */
    toggleRule(id: number, enabled: boolean): Promise<void>;
    /**
     * 设置弱网延迟：每条请求转发前先等待指定毫秒数。
     * @param ms 延迟毫秒，0 表示关闭；超过 10000 时按 10000 处理。
     * @returns 设置完成后兑现。
     * @example
     * await qingqi.engines.capture.setDelay(1500); // 模拟弱网
     */
    setDelay(ms: number): Promise<void>;
    /**
     * 读取当前弱网延迟。
     * @returns 延迟毫秒数，0 表示未开启。
     */
    delay(): Promise<number>;
    /**
     * 列出被断点挂起的请求；命中 `breakpoint` 规则的请求会在此等待处置（最多 60 秒）。
     * @returns 挂起请求数组，通常 0～1 条。
     * @example
     * const [held] = await qingqi.engines.capture.pending();
     * if (held) await qingqi.engines.capture.decide(held.id, { action: "abort" });
     */
    pending(): Promise<CapturePending[]>;
    /**
     * 处置一条挂起请求；不调用则 60 秒后自动放行。
     * @param id 挂起 id，来自 {@link CapturePending.id}。
     * @param options 处置方式与（`mock` 时的）回包内容。
     * @returns 处置下发后兑现。
     */
    decide(
      id: number,
      options: { action: CaptureDecision; status?: number; body?: string }
    ): Promise<void>;
    /**
     * 开启或关闭 HTTPS 解密（中间人）。
     *
     * 关闭时 CONNECT 只记录目标主机；开启后本地终止 TLS 并记录明文请求 / 响应。
     * 必须先把 `caPem()` 导出的根证书安装到系统钥匙串并设为
     * 「始终信任」，否则浏览器会因证书不受信任而中断连接。
     * @param enabled 为 true 开启解密。
     * @returns 设置完成后兑现。
     */
    setHttpsDecrypt(enabled: boolean): Promise<void>;
    /**
     * 导出 HTTPS 解密用的根证书 PEM。
     * @returns 根证书的 PEM 文本；用户需写入 .cer 文件并安装信任。
     */
    caPem(): Promise<string>;
  };
  /** SSH / SFTP 远程引擎子 API。 */
  remote: {
    /**
     * 建立远程连接。
     * @param opts 连接选项，含主机、用户名与凭据。
     * @returns 会话对象。
     */
    connect(opts: RemoteConnectOptions): Promise<RemoteSession>;
    /**
     * 向会话写入终端数据。
     * @param sessionId 会话 id。
     * @param data 原始终端字节对应的文本。
     * @returns 写入完成后兑现。
     */
    write(sessionId: string, data: string): Promise<void>;
    /**
     * 执行一条远程命令。
     * @param sessionId 会话 id。
     * @param command 要执行的命令。
     * @returns 退出码与输出。
     */
    exec(sessionId: string, command: string): Promise<ProcessResult>;
    /**
     * 断开会话。
     * @param sessionId 会话 id。
     * @returns 断开完成后兑现。
     */
    disconnect(sessionId: string): Promise<void>;
    /**
     * 列出全部会话。
     * @returns 会话数组。
     */
    list(): Promise<RemoteSession[]>;
    /**
     * 订阅会话事件。
     * @param cb 事件到达时调用。
     * @returns 取消订阅函数。
     */
    onEvent(cb: (event: EngineEvent) => void): Dispose;
  };
  /** helper 进程调度子 API（高级）。 */
  helper: {
    /**
     * 启动一个命名 helper；返回可 RPC 的句柄。
     * 当前 helper 与引擎在同一进程内运行，因此不需要启动参数。
     * @param name helper 名，如 `"download"`。
     * @returns 可 RPC 的 helper 句柄。
     * @throws {@link HostError} `E_NOT_FOUND` 名字未知。
     */
    spawn(name: string): Promise<HelperHandle>;
    /**
     * 查询 helper 是否在运行。
     * @param name helper 名。
     * @returns 运行中返回 true。
     */
    isRunning(name: string): Promise<boolean>;
    /**
     * 列出可用 helper 及其版本。
     * @returns helper 信息数组。
     */
    list(): Promise<{ name: string; version: string; available: boolean }[]>;
  };
}

/** helper 进程发出的事件。 */
export interface HelperEvent {
  /** 事件类型。 */
  type: string;
  /** 会话 id（多会话 helper 使用）。 */
  sessionId?: string;
  /** 事件载荷。 */
  payload: unknown;
}

/** 一个运行中的 helper 进程句柄。 */
export interface HelperHandle {
  /** helper 名。 */
  name: string;
  /** 进程 id；进程内 helper 固定为 0。 */
  pid: number;
  /**
   * 调用 helper 上的方法。
   * @typeParam T 期望的返回类型。
   * @param method 方法名，如 `"download.list"`。
   * @param params 方法参数，省略时为空。
   * @returns 方法返回值。
   * @throws {@link HostError} `E_UNSUPPORTED` 该 helper 没有此方法。
   */
  rpc<T = unknown>(method: string, params?: unknown): Promise<T>;
  /**
   * 订阅 helper 事件。
   * @param cb 事件到达时调用。
   * @returns 取消订阅函数。
   */
  onEvent(cb: (event: HelperEvent) => void): Promise<Dispose>;
  /**
   * 关闭 helper 并释放它创建的订阅。
   * @returns 关闭完成后兑现。
   */
  close(): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Qingqi — 宿主能力总入口
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 宿主注入给插件的能力总入口。插件通过 `createHostApi(pluginId)` 获取。
 *
 * 命名空间按能力域分为三组，与宿主内部实现无关：
 * - **基础能力**：`app` `fs` `store` `db` `secrets` `clipboard` `data` `media` `net` `proc`
 * - **宿主集成**：`window` `notify` `commands` `settings` `events` `hotkey` `tray` `i18n`
 * - **高级引擎**：`engines`（内置插件专用）
 *
 * @example
 * ```ts
 * const qingqi = createHostApi("com.example.my-plugin");
 * const rows = await qingqi.clipboard.history.query({ limit: 20 });
 * await qingqi.store.set("lastCount", rows.length);
 * ```
 */
export interface Qingqi {
  // 基础能力
  /** 应用身份、环境与系统级动作。 */
  app: AppAPI;
  /** 文件系统访问。 */
  fs: FsAPI;
  /** 插件私有键值存储。 */
  store: StoreAPI;
  /** 插件私有 SQLite 数据库。 */
  db: DbAPI;
  /** 插件私有密钥存储。 */
  secrets: SecretsAPI;
  /** 系统剪贴板与历史。 */
  clipboard: ClipboardAPI;
  /** 纯数据处理（JSON / base64 / 时间戳）。 */
  data: DataAPI;
  /** 图片与二维码处理。 */
  media: MediaAPI;
  /** HTTP 请求。 */
  net: NetAPI;
  /** 进程执行。 */
  proc: ProcAPI;

  // 宿主集成
  /** 窗口形态与标题栏状态。 */
  window: WindowAPI;
  /** 系统通知。 */
  notify: NotifyAPI;
  /** 命令注册与调用。 */
  commands: CommandsAPI;
  /** 宿主偏好设置。 */
  settings: SettingsAPI;
  /** 事件总线。 */
  events: EventsAPI;
  /** 全局快捷键。 */
  hotkey: HotkeyAPI;
  /** 菜单栏托盘。 */
  tray: TrayAPI;
  /** 国际化。 */
  i18n: I18nAPI;

  // 高级引擎
  /** 高级能力后端（内置插件专用）。 */
  engines: EnginesAPI;

  /**
   * 释放本实例创建的全部订阅与资源（快捷键、托盘项、剪贴板监听等）。
   * 建议在 `deactivate` 中调用；调用后实例仍可用，但之前的订阅不再触发。
   *
   * @example
   * ```ts
   * deactivate: () => qingqi.dispose()
   * ```
   */
  dispose(): void;

  /** 当前宿主 API 绑定的插件 id；宿主自身为 `"com.qingqi.host"`。 */
  readonly pluginId: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 插件定义与生命周期
// ─────────────────────────────────────────────────────────────────────────────

/** 插件的实现方式。 */
export type PluginType = "jsx" | "template" | "ui-helper";

/** 窗口/会话的恢复级别。 */
export type RestoreLevel = "full" | "windows" | "none";

/** 插件清单里可声明的显示形态（不含运行时的 `"none"`）。 */
export type ManifestForm = Exclude<PluginForm, "none">;

/**
 * 独立窗口的浮层级别，只决定它相对其他 App 窗口的高度。
 * - `normal`：普通窗口层级（默认）。
 * - `floating`：悬浮层级，浮于普通窗口之上。
 * - `aboveDock`：最高层级，浮于 Dock / 菜单栏之上。
 *
 * 是否进入其他 App 的全屏 Space 由 `window.overFullscreen` 单独控制，
 * 与层级正交：层级高不代表会覆盖别人的全屏软件。
 */
export type WindowLevel = "normal" | "floating" | "aboveDock";

/** 插件清单：描述插件身份、形态与能力声明。 */
export interface PluginManifest {
  /** 插件显示名。 */
  name: string;
  /** 一句话说明。 */
  description: string;
  /** 图标名（对应内置图标集）。 */
  icon: string;
  /** 搜索关键词。 */
  keywords?: string[];
  /** 前缀触发词。 */
  prefixes?: string[];
  /** 所需 SDK 契约版本，默认 `"1.0"`。 */
  apiVersion?: string;
  /** 运行时版本要求。 */
  engines?: { nsh?: string };
  /** 实现方式，默认 `"jsx"`。 */
  type?: PluginType;
  /** 默认显示形态，默认 `"inline"`。 */
  form?: ManifestForm;
  /**
   * 是否声明常驻后台服务。为 `true` 时宿主在启动时调用 `startBackground`，
   * 与窗口 / 内联会话无关；窗口关闭、启动器隐藏都不会中断它。
   * 默认 `false`。`form: "background"` 的插件隐式视为 `true`。
   */
  background?: boolean;
  /** 独立窗口配置。 */
  window?: {
    /** 默认宽度。 */
    width?: number;
    /** 默认高度。 */
    height?: number;
    /** 最小宽度。 */
    minWidth?: number;
    /** 最小高度。 */
    minHeight?: number;
    /** 是否允许多个实例。 */
    multiple?: boolean;
    /** 浮层级别，默认 `normal`；只控制窗口高度，不决定是否进入其他 App 的全屏 Space。 */
    level?: WindowLevel;
    /**
     * 是否允许窗口显示在其他 App 的全屏 Space 之上。
     * 默认 `false`：窗口只留在自己所在的桌面 Space，不覆盖全屏软件。
     * 只有启动器、剪贴板这类随时要唤起的全局入口才应打开；开启后窗口会使用
     * `workspaces="all"`，未声明 `level` 时按 `floating` 处理。
     */
    overFullscreen?: boolean;
    /** 空闲多少秒后回收，0 表示不回收。 */
    idleTimeoutSecs?: number;
  };
  /** 内联画布配置。 */
  inline?: {
    /** 默认高度。 */
    defaultHeight?: number;
    /**
     * 插件是否消费启动器顶栏的实时输入。
     *
     * 为 `true` 时进入内联后顶栏输入框保持焦点，用户直接打字即可把内容送进插件
     * （二维码、模板换算这类没有自己的输入框的插件）；默认 `false`，焦点交给
     * 插件自己的输入框 / 按钮，避免顶栏输入法浮层挡住插件内容。
     */
    launcherInput?: boolean;
  };
  /** 会话恢复级别，默认 `"windows"`。 */
  restore?: RestoreLevel;
  /** 声明 helper 后端（ui-helper 类型使用）。 */
  helper?: { name: string; binary: string; version: string; capabilities?: string[] };
  /** 模板型插件的默认呈现模式（type 为 "template" 时使用）。 */
  template?: { mode: "none" | "list" | "doc" };
}

/** 用户触发一个功能时的动作描述。 */
export interface TemplateAction {
  /** 功能 id。 */
  code: string;
  /** 输入源类型（text / url / file 等）。 */
  type: string;
  /** 用户当前输入。 */
  payload: string;
}

/** 列表模式下的一行。 */
export interface TemplateListItem {
  /** 主标题。 */
  title: string;
  /** 副标题。 */
  description?: string;
  /** 图标名。 */
  icon?: string;
}

/** 模板型插件的单个功能处理逻辑。 */
export interface TemplateHandler {
  /** 结果呈现方式：`"none"` 无 UI / `"list"` 列表 / `"doc"` 文档。 */
  mode: "none" | "list" | "doc";
  /**
   * 功能被触发（回车）时调用。
   * @param action 本次触发的动作描述。
   * @returns 列表项数组（mode 为 list）、文档文本（mode 为 doc）或空值。
   */
  enter?: (action: TemplateAction) => Promise<TemplateListItem[] | string | void>;
  /**
   * 用户在列表中选中一行时调用。
   * @param action 本次触发的动作描述。
   * @param item 用户选中的列表项。
   * @returns 选中处理完成后兑现。
   */
  select?: (action: TemplateAction, item: TemplateListItem) => Promise<void>;
}

/** 内联画布句柄。仅在插件以内联形态激活时非 null。 */
export interface InlineHandle {
  /**
   * 读取当前画布高度。
   * @returns 高度像素值。
   */
  height(): number;
  /**
   * 调整画布高度。
   * @param height 目标高度，有效范围 180–900 像素。
   * @returns 无返回值。
   */
  setHeight(height: number): void;
  /**
   * 读取启动器输入框的当前文本。
   * @returns 输入文本。
   */
  input(): string;
  /**
   * 订阅输入变化。
   * @param cb 文本变化时调用，带最新文本。
   * @returns 取消订阅函数。
   */
  onInput(cb: (text: string) => void): Dispose;
  /**
   * 把内联画布转为独立窗口。
   * @returns 窗口创建完成后兑现。
   */
  detach(): Promise<void>;
}

/** 独立窗口句柄。仅在插件以窗口形态激活时非 null。 */
export interface WindowHandle {
  /** 窗口 id。 */
  id: string;
  /**
   * 关闭窗口。
   * @returns 无返回值。
   */
  close(): void;
  /**
   * 把窗口置前并聚焦。
   * @returns 无返回值。
   */
  focus(): void;
  /**
   * 归并回启动器内联画布。
   * @returns 归并完成后兑现。
   */
  attach(): Promise<void>;
}

/** 插件会话快照，用于宿主重启后恢复。 */
export interface PluginSnapshot {
  /** 窗口几何与位置。 */
  windows?: { id: string; width: number; height: number; x?: number; y?: number; pluginState?: unknown }[];
  /** 引擎会话（如远程连接）。 */
  sessions?: { sessionId: string; kind: string; meta?: unknown }[];
  /** 插件自定义状态。 */
  custom?: unknown;
}

/**
 * 插件激活时宿主注入的上下文。
 *
 * `qingqi` 是能力入口；`inline` / `window` 是当前实例的便捷句柄，
 * 与 `qingqi.window` 操作同一个窗口，但已绑定当前插件 id。
 *
 * @example
 * ```ts
 * export default definePlugin({
 *   id: "com.example.hello",
 *   manifest: { name: "你好", description: "示例", icon: "zap" },
 *   activate: ({ qingqi, input }) => qingqi.store.set("lastInput", input),
 *   render: ({ input }) => <Text>{input}</Text>,
 * });
 * ```
 */
export interface PluginContext {
  /** 宿主能力入口（已绑定当前插件 id）。 */
  qingqi: Qingqi;
  /** 当前插件 id。 */
  id: string;
  /** 当前激活的功能入口。 */
  featureId?: string;
  /** 当前输入文本。 */
  input: string;
  /** 内联画布句柄；非内联形态为 null。 */
  inline: InlineHandle | null;
  /** 独立窗口句柄；非窗口形态为 null。 */
  window: WindowHandle | null;
  /**
   * 设置窗口标题栏右侧的状态摘要。
   *
   * 用于表达「一眼就知道的当前状态」，例如图片压缩的「已节省 2.1 MB」、
   * 下载器的「2 个任务进行中」。传空串清除。内联形态下不显示。
   *
   * @param text 要显示的摘要；空串表示清除。
   * @returns 无返回值。
   * @example
   * ```ts
   * export default definePlugin({
   *   id: "com.example.hello",
   *   manifest: { name: "你好", description: "示例", icon: "zap" },
   *   render: ({ setNote }) => {
   *     effect(() => setNote(`已处理 ${count()} 项`));
   *     return <Text>…</Text>;
   *   },
   * });
   * ```
   */
  setNote(text: string): void;
  /**
   * 在标题栏右侧放一组插件动作（`＋ 新建` / `删除` 这类）。
   *
   * 设计稿把窗口级动作统一放在标题栏，插件用这个方法把自己的按钮交出去；
   * 传 `null` 清除。内联形态下不显示。
   *
   * @param node 要渲染的元素；`null` 表示清除。
   * @returns 无返回值。
   * @example
   * ```tsx
   * export default definePlugin({
   *   id: "com.example.hello",
   *   manifest: { name: "你好", description: "示例", icon: "zap" },
   *   render: ({ setTitleExtra }) => {
   *     setTitleExtra(<BtnText label="＋ 新建" onPress={add} />);
   *     return <Text>…</Text>;
   *   },
   * });
   * ```
   */
  setTitleExtra(node: JSX.Element | null): void;
}

/**
 * 一个插件的完整定义。由 `definePlugin()` 构造，插件不要手写此对象的全部字段。
 *
 * @example
 * ```tsx
 * export default definePlugin({
 *   id: "com.example.hello",
 *   manifest: { name: "你好", description: "示例插件", icon: "zap" },
 *   contributes: { features: [{ id: "open", title: "你好", cmds: ["你好"] }] },
 *   render: ({ input }) => <Text>{input}</Text>,
 * });
 * ```
 */
export interface PluginDefinition {
  /** 反向域名 id，全局唯一。 */
  id: string;
  /** 插件清单（apiVersion 由 definePlugin 补齐）。 */
  manifest: PluginManifest & { apiVersion: string };
  /** 功能入口声明。 */
  contributes?: { features?: FeatureDescriptor[] };
  /** 模板型插件的功能处理表，键为 feature id。 */
  template?: Record<string, TemplateHandler>;
  /**
   * 插件激活时调用，每次打开会话都会触发。
   * @param ctx 宿主注入的上下文。
   * @returns 可返回 Promise，宿主会等待完成后再渲染。
   */
  activate?(ctx: PluginContext): void | Promise<void>;
  /**
   * 常驻后台服务启动钩子。仅当 `manifest.background` 为 `true`（或
   * `manifest.form` 为 `"background"`）时在宿主启动时调用一次，
   * 幂等于窗口生命周期；未实现时回退调用 `activate`。
   * @param ctx 宿主注入的后台上下文（`inline` / `window` 均为 null）。
   * @returns 启动完成后兑现。
   */
  startBackground?(ctx: PluginContext): void | Promise<void>;
  /**
   * 常驻后台服务停止钩子，在宿主退出或插件被禁用时调用，
   * 应释放监听、定时器与订阅；未实现时回退调用 `deactivate`。
   * @param ctx 宿主注入的后台上下文。
   * @returns 清理完成后兑现。
   */
  stopBackground?(ctx: PluginContext): void | Promise<void>;
  /**
   * JSX 插件的渲染入口。
   * @param ctx 宿主注入的上下文。
   * @returns 要显示的界面元素。
   */
  render?(ctx: PluginContext): JSX.Element | Promise<JSX.Element>;
  /**
   * 生成会话快照，供宿主重启后恢复。
   * @param ctx 宿主注入的上下文。
   * @returns 快照对象。
   */
  snapshot?(ctx: PluginContext): PluginSnapshot | Promise<PluginSnapshot>;
  /**
   * 从快照恢复会话。
   * @param ctx 宿主注入的上下文。
   * @param snapshot 之前保存的快照。
   * @returns 恢复完成后兑现。
   */
  restore?(ctx: PluginContext, snapshot: PluginSnapshot): void | Promise<void>;
  /**
   * 插件停用时调用；应释放所有订阅与资源。
   * @param ctx 宿主注入的上下文。
   * @returns 清理完成后兑现。
   */
  deactivate?(ctx: PluginContext): void | Promise<void>;
}
