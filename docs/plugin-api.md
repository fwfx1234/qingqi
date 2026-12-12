# QingQi插件原子接口文档

> 契约版本：`apiVersion = "1.0"`（插件 manifest 声明的主版本）· 宿主 nsh：`0.9.0`
> 文档修订：1.4（见 §29 变更记录）
> 配套：[plugin-platform.md](plugin-platform.md)（架构与落地计划）、[plugin-guide.md](plugin-guide.md)（插件开发教程与运行原理）
> 本文是插件作者与宿主实现之间的**唯一契约**。宿主内部模块可自由重构，此文档中的名字与语义不得随意变更。

---

## 1. 约定

### 1.1 调用形式（单一宿主 API 对象）

```ts
import { qingqi } from "@qingqi/sdk";   // 运行时读 globalThis.qingqi，无副作用

const rows = await qingqi.clipboard.history.query({ kind: "text", limit: 50 });
await qingqi.proc.run({ cmd: "echo", args: ["hello"] });
```

- 所有能力挂在一个 `qingqi` 宿主 API 对象下，按**命名空间**组织：`qingqi.<namespace>.<verb>()`。
- 命名空间是「能力边界」：新增系统能力或 AI 能力 = 新增命名空间（如 `qingqi.ai`、`qingqi.system`），**不改动既有命名空间**。
- 所有方法**默认异步**（返回 `Promise`），除非签名标注 `sync`。
- 参数超过 2 个时使用**单一 options 对象**，便于后续加字段。
- 命名：`名词.动词`，动词限定为 `get / set / list / query / add / remove / update / open / close / start / stop / run / subscribe`。
- 资源型返回值（窗口、句柄、订阅、会话、进程）必须提供 `close()` 或返回 `Dispose`。
- 取消统一用 `AbortSignal`；不支持取消的方法会在说明中写明。

### 1.2 三条硬规则

| 规则 | 说明 |
|---|---|
| **一调用一效果** | `download.add()` 只登记任务，不自动开始；开始是 `start()`。原子接口不隐藏副作用。 |
| **幂等** | `open` 同一 id 返回已存在句柄；`close` 已关闭不报错；`set` 同值不触发事件。 |
| **不返回活对象** | 返回值只含可序列化数据；需要回调时用 `subscribe` / `onXxx`，返回 `Dispose`。 |

### 1.3 错误

**所有失败统一抛 `HostError`**，不通过返回值传递错误（唯一例外是「校验结果本身就是数据」的场景，如 `data.json.validate()` 返回 `{ valid, error }`）。`isHostError()` 用于识别：

```ts
import { isHostError } from "@qingqi/sdk";

try {
  await qingqi.fs.read("/secret");
} catch (error) {
  if (isHostError(error) && error.code === "E_PERMISSION") {
    /* 无权限 */
  }
}
```

```ts
interface HostError extends Error {
  name: "HostError";
  code: ErrorCode;
  message: string;                       // 面向开发者
  details?: Record<string, unknown>;     // 结构化补充，如 { path, line }
  retryable: boolean;
}

type ErrorCode =
  | "E_NOT_FOUND"       // 资源不存在
  | "E_EXISTS"          // 已存在（幂等语义下常返回句柄而非报错）
  | "E_INVALID"         // 参数非法
  | "E_PERMISSION"      // 缺少系统权限
  | "E_CONFLICT"        // 状态冲突（如代理已在运行）
  | "E_BUSY"            // 资源占用
  | "E_TIMEOUT"         // 超时
  | "E_CANCELLED"       // 已取消（AbortSignal）
  | "E_UNSUPPORTED"     // 当前平台或版本不支持
  | "E_ENGINE_GONE"     // helper 进程已崩溃/断连，可重试 spawn
  | "E_NETWORK"         // 网络请求失败
  | "E_INTERNAL";       // 宿主内部错误
```

### 1.4 版本与兼容

- `apiVersion` 主版本：`1.x` 兼容，`2.0` 才允许删改字段/方法。
- 宿主启动校验插件 `manifest.apiVersion` major 与 `manifest.engines.nsh` 精确版本。
- 不满足 → 插件置「不兼容」，管理器展示原因，**不加载、不影响其他插件**。

---

## 2. 宿主 API 总览

```ts
declare const qingqi: {
  // —— 基础能力（随宿主编译，进程内调用；任何插件都可用）——
  app:        AppAPI;       // 应用身份、环境、系统级动作
  fs:         FsAPI;        // 文件系统
  store:      StoreAPI;     // 插件私有 KV
  db:         DbAPI;        // 插件私有 SQLite（SQL + 集合双层）
  secrets:    SecretsAPI;   // 插件私有密钥
  clipboard:  ClipboardAPI; // 剪贴板与历史
  data:       DataAPI;      // JSON / base64 / 时间戳（纯函数）
  media:      MediaAPI;     // 图片压缩 / 二维码
  net:        NetAPI;       // HTTP 请求
  proc:       ProcAPI;      // 进程执行

  // —— 宿主集成（与启动器 / 系统 UI 交互）——
  window:     WindowAPI;
  notify:     NotifyAPI;
  commands:   CommandsAPI;
  settings:   SettingsAPI;
  events:     EventsAPI;
  hotkey:     HotkeyAPI;
  tray:       TrayAPI;
  i18n:       I18nAPI;

  // —— 高级引擎（内置插件专用，独立进程，按需唤起）——
  engines: {
    download: DownloadAPI;
    display:  DisplayAPI;
    proxy:    ProxyAPI;
    capture:  CaptureAPI;
    remote:   RemoteAPI;
    helper:   HelperAPI;
  };

  dispose(): void;           // 释放订阅与资源

  readonly pluginId: string;
};
```

> **命名空间按能力域分组**，与宿主内部模块、内置插件实现无关：
> - **基础能力**：任何插件都可使用，是 SDK 的主体；
> - **宿主集成**：与启动器 / 系统 UI 的交互协议；
> - **高级引擎 `engines.*`**：主要服务QingQi的内置插件（下载管理器、外接屏优化、抓包、远程管理等），由独立 helper 进程承载。普通插件应优先用基础能力；使用引擎意味着依赖宿主的具体实现，升级时请关注 `apiVersion`。

### 2.1 `helper` — helper 调度通道

> 底层通道：UI + helper 插件（P3）通过 `qingqi.engines.helper.spawn()` 启动并 RPC 自带 helper。普通插件开发者**不直接接触**，而是用 `qingqi.engines.download` / `qingqi.engines.remote` 等高层命名空间——它们内部已封装了 helper 调度。

```ts
interface HelperAPI {
  // 按需唤起一个官方预装 helper，返回句柄（引用计数 +1）
  spawn(name: HelperName, opts?: HelperSpawnOptions): Promise<HelperHandle>;

  // 查询 helper 是否已在运行（不唤起）
  isRunning(name: HelperName): Promise<boolean>;

  // 列出已安装的官方 helper 及版本
  list(): Promise<{ name: HelperName; version: string; available: boolean }[]>;
}

type HelperName = "remote" | "proxy" | "download" | "display";

interface HelperSpawnOptions {
  args?: string[];            // 透传给 helper 进程的启动参数
  env?: Record<string, string>;  // 追加环境变量（凭据建议走 env，不经命令行）
}

interface HelperHandle {
  name: HelperName;
  pid: number;

  // 远程过程调用（JSON-RPC 2.0）
  rpc<T = unknown>(method: string, params?: unknown): Promise<T>;

  // 订阅 helper 推送的流式事件（终端输出、传输进度、抓包记录等）
  onEvent(cb: (event: HelperEvent) => void): Promise<Dispose>;

  // 主动关闭（引用计数 -1；归零后由宿主按空闲策略回收）
  close(): Promise<void>;
}

interface HelperEvent {
  type: string;          // 事件类型，如 "terminal.output" / "transfer.progress"
  sessionId?: string;    // 关联会话
  payload: unknown;      // 事件数据
}
```

**约定**：

- `spawn` 幂等：同名 helper 已运行时返回已有句柄，引用计数 +1，不重复起进程。
- 凭据（SSH 密码、密钥路径等）通过 `env` 或 stdin 传递，**禁止放进命令行参数**（避免进程列表泄露）。
- helper 崩溃 → 宿主标记相关会话失效，后续 RPC 抛 `E_ENGINE_GONE`；插件可重试 `spawn`。
- 生命周期：`close()` 引用计数 -1；归零后由宿主按空闲超时回收；宿主退出时强杀。

---

## 3. `app` — 应用身份与环境

> 原 `host` 与 `app` 两个命名空间已合并为 `app`：两者都描述「宿主是谁、能做什么」，拆开只会让插件作者困惑该用哪个。`host.version` / `host.showItemInFolder` 等同义别名已删除。

```ts
interface AppAPI {
  info(): Promise<AppInfo>;                      // 名称/版本/平台/架构/apiVersion/nshVersion
  paths(): Promise<AppPaths>;
  openExternal(target: string): Promise<void>;   // 用系统默认方式打开 URL 或文件
  revealInFolder(path: string): Promise<void>;   // 资源管理器/访达中定位并选中
  quit(): void;                                  // 退出宿主
  relaunch(): void;                              // 重启宿主
}

interface AppInfo {
  name: string; version: string;
  platform: "macos" | "windows" | "linux";
  arch: string; apiVersion: string; nshVersion: string;
}

interface AppPaths {
  data: string;        // 应用数据目录
  config: string;      // 配置目录
  logs: string;        // 日志目录
  home: string;        // 用户主目录
  desktop: string;     // 桌面
  downloads: string;   // 下载目录
  temp: string;        // 临时目录
}
```

---

## 4. `fs` — 文件系统

路径作用域：默认仅插件自身数据目录；其余路径需用户通过文件选择器显式授权（`pickFile`/`pickDirectory`）。宿主不做权限拦截，插件可直接访问任意路径——责任在使用插件的用户。

```ts
interface FsAPI {
  read(path: string, opts?: { encoding?: "utf8" | "base64" }): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  write(path: string, data: string | Uint8Array): Promise<void>;
  append(path: string, data: string): Promise<void>;
  remove(path: string, opts?: { recursive?: boolean }): Promise<void>;
  copy(src: string, dst: string, opts?: { overwrite?: boolean }): Promise<void>;
  move(src: string, dst: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  stat(path: string): Promise<FileStat>;
  mkdir(path: string, opts?: { recursive?: boolean }): Promise<void>;
  readDir(path: string): Promise<DirEntry[]>;
  watch(path: string, cb: (events: FsEvent[]) => void): Promise<Dispose>;
  pickFile(opts?: PickOptions): Promise<string | null>;      // 打开文件选择器
  pickFiles(opts?: PickOptions): Promise<string[] | null>;
  pickDirectory(opts?: PickOptions): Promise<string | null>;
  pickSavePath(opts?: SaveOptions): Promise<string | null>;  // 保存对话框
  pluginDataDir(): Promise<string>;                          // 本插件数据目录（默认读写范围）
  pluginAssetsDir(): Promise<string>;                        // 本插件资源目录（asset:/）
}

interface FileStat {
  path: string;
  isFile: boolean;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  mtimeMs: number;
}

interface DirEntry {
  name: string;
  path: string;
  isFile: boolean;
  isDir: boolean;
  isSymlink: boolean;
}

interface FsEvent {
  kind: "create" | "modify" | "remove";
  path: string;
}

interface PickOptions {
  title?: string;
  filters?: { name: string; extensions: string[] }[];
  multiple?: boolean;
  defaultPath?: string;
}

interface SaveOptions {
  title?: string;
  defaultName?: string;
  filters?: { name: string; extensions: string[] }[];
}
```

---

## 5. `store` — 键值存储（持久化）

> 基于 SQLite 的持久键值，替代 nsh `Storage`（后者 5 MB 上限，见平台文档 F4）。适用于设置、历史、缓存。**大块/二进制数据走 `fs` 落盘**，store 只存元数据与索引。

```ts
interface StoreAPI {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
  keys(): Promise<string[]>;
  list(prefix?: string): Promise<{ key: string; value: unknown }[]>;
  // 事务式批量写
  setMany(entries: Record<string, unknown>): Promise<void>;
  removeMany(keys: string[]): Promise<void>;
}

// 结构化查询（面向列表/历史类数据，返回原生类型）
interface StoreQuery {
  query<T = unknown>(opts: {
    prefix?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ key: string; value: T }[]>;
}
```

> 插件级隔离：每个 `qingqi.store` 自动以插件 id 为前缀，插件之间互不可见。跨插件共享用 `events` + 明确的公开接口。

### 5.1 `db` — 插件数据库（SQL + 对象双层）

> `store` 是键值存储，适合设置、简单历史；**当插件需要关系型查询**（下载任务列表、API 集合、抓包记录、多字段过滤/排序/统计）时，用 `qingqi.db`。
> 每个插件一个**独立 SQLite 库**（按插件 id 隔离），提供两层接口：**受控 SQL**（表达力）打底 + **对象 API**（易用）糖。

```ts
interface DbAPI {
  // —— 底层：受控 SQL（隔离约束）——
  sql: {
    // 执行单条语句（含参数化绑定，防注入）
    run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertId: number }>;
    // 查询多行（只读）
    query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
    // 查询单行
    queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
    // 执行 DDL/批量语句（建表、索引、迁移）
    exec(sql: string): Promise<void>;
    // 事务：回调内全部语句原子提交，抛错即回滚
    transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T>;
  };

  // —— 上层：对象 API（collection 糖，内部走受控 SQL）——
  collection<T = Record<string, unknown>>(name: string): DbCollection<T>;

  // 元信息
  listTables(): Promise<string[]>;
  migrate(version: number, steps: { to: number; sql: string }[]): Promise<void>;  // 版本化迁移
}

interface DbTransaction {
  run(sql: string, params?: unknown[]): Promise<{ changes: number; lastInsertId: number }>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface DbCollection<T> {
  insert(doc: T): Promise<{ id: number }>;
  insertMany(docs: T[]): Promise<{ ids: number[] }>;
  update(id: number, patch: Partial<T>): Promise<boolean>;
  remove(id: number): Promise<boolean>;
  get(id: number): Promise<T | null>;
  find(opts?: {
    where?: Partial<T>;              // 等值过滤
    sort?: { field: keyof T & string; dir: "asc" | "desc" };
    limit?: number;
    offset?: number;
  }): Promise<T[]>;
  count(where?: Partial<T>): Promise<number>;
  clear(): Promise<number>;
}
```

**受控 SQL 的隔离约束（宿主在命名与作用域上统一管理，避免插件之间互相污染）**：

- 每个插件只能操作自己的库（按插件 id 隔离），`ATTACH` / 跨库路径不被支持。
- 禁止 `PRAGMA` 中影响宿主的部分（如 `journal_mode` 由宿主统一管理）；允许只读查询类 pragma。
- 表名默认带 `plugin_<id>_` 前缀（对象 API 自动处理），插件 SQL 里直接写表名时由宿主改写，防跨插件表冲突。
- SQL 必须走参数绑定（`params`），拼接字符串由宿主 lint 阶段告警。

> 以上是**数据隔离**设计，不是安全沙箱。插件本身可自由访问系统能力，责任在使用插件的用户。

**store 与 db 的取舍**：

| 场景 | 用 |
|---|---|
| 单个设置、简单 key-value | `store` |
| 需要多字段过滤/排序/统计/事务 | `db` |
| 大块二进制 | `fs` 落盘，store/db 存路径 |

---

## 6. 安全立场（用户负责）

QingQi 插件接口**不做细粒度授权弹窗**；包签名验证默认关闭，可在工作台开启。插件可以调用 `qingqi.*` 暴露的能力（文件、进程、网络、剪贴板、系统设置、helper 引擎等），能力经 `qingqi.call` 通道转发。

**责任在使用插件的用户**：安装/启用某个插件，即表示用户信任该插件来源并接受其行为。宿主仅提供：

- 插件管理器里展示插件的**来源、作者、版本**等元数据（若有），供用户自行判断；
- 数据层面的**隔离**（`store`/`db`/`secrets` 按插件 id 隔离），这是工程组织手段，不是安全边界。

> 因此本设计**不区分官方/第三方插件**，也**不引入进程级沙箱**。若将来要构建更严格的信任体系（细粒度权限、进程隔离），属于独立演进方向，不在当前接口契约内。

---

## 7. `secrets` — 密钥存储

> 走系统密钥链（macOS Keychain / Windows Credential Manager）。插件只存不读明文（`get` 返回的值仅用于注入，不展示）。

```ts
interface SecretsAPI {
  set(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  list(): Promise<string[]>;  // 只返回 key，不含值
}
```

---

## 8. `app.system` — 应用索引与系统动作（规划中，未实现）

> ⚠️ 本节的应用索引 / 开机自启等能力**尚未在 SDK 中实现**，是后续版本的规划。
> 当前 `qingqi.app` 以 §3 为准（身份、环境、系统级动作）。为避免混淆，规划中的这部分
> 未来将落在 `qingqi.app.system.*`，不占用主 `app` 命名空间。

```ts
interface AppSystemAPI {
  // 已安装应用索引（供启动器）
  list(query?: string, opts?: { limit?: number }): Promise<AppEntry[]>;
  launch(path: string, args?: string[]): Promise<void>;
  launchById(id: string, args?: string[]): Promise<void>;

  // 开机自启
  getLaunchAtLogin(): Promise<boolean>;
  setLaunchAtLogin(enabled: boolean): Promise<void>;

  // 系统信息
  osVersion(): Promise<string>;
  hostname(): Promise<string>;

  // 系统动作
  openSystemPreferences(pane?: string): Promise<void>;
  openAccessibilitySettings(): Promise<void>;
  trash(path: string): Promise<void>;       // 移入回收站/废纸篓，非直接删除
}

interface AppEntry {
  id: string;          // 稳定 id（bundleId / 注册表键）
  name: string;
  path: string;
  icon: string;        // asset: 或 data: URL
  keywords: string[];
  category?: string;
}
```

---

## 9. `clipboard` — 剪贴板（核心能力）

> 这是唯一「随包内置」的插件领域，但历史存储仍作为原子能力开放，供其他插件读取与写回。

```ts
interface ClipboardAPI {
  // 读写系统剪贴板
  read(): Promise<ClipboardPayload>;
  readText(): Promise<string>;
  readImage(): Promise<string | null>;      // 返回临时 PNG 路径
  readFiles(): Promise<string[]>;
  writeText(text: string): Promise<void>;
  writeImage(imagePath: string): Promise<void>;
  writeFiles(paths: string[]): Promise<void>;
  clear(): Promise<void>;
  has(kind?: ClipboardItemKind): Promise<boolean>;

  // 历史（SQLite 持久化）
  history: {
    query(opts?: {
      kind?: ClipboardItemKind;
      query?: string;
      filter?: ClipboardFilter;
      limit?: number;
      offset?: number;
    }): Promise<ClipboardRecord[]>;
    latest(): Promise<ClipboardRecord | null>;
    togglePin(id: number): Promise<boolean | null>;
    remove(id: number): Promise<boolean>;
    clear(opts?: { pinnedOnly?: boolean }): Promise<number>;
    copyToClipboard(id: number): Promise<void>;   // 历史记录写回系统剪贴板
  };

  // 配置与监听
  config: {
    get(): Promise<ClipboardConfig>;
    set(patch: Partial<ClipboardConfig>): Promise<ClipboardConfig>;
    parseIgnorePatterns(text: string): Promise<string[]>;
    normalizeHotkey(text: string): Promise<string | null>;
  };
  // 监听剪贴板变化（后台捕获）
  onChanged(cb: (payload: ClipboardPayload) => void): Promise<Dispose>;
}

type ClipboardItemKind = "text" | "image" | "files";

interface ClipboardPayload {
  text?: string;
  imagePath?: string;
  filePaths?: string[];
}

interface ClipboardRecord {
  id: number;
  kind: ClipboardItemKind;
  content: string;      // 文本内容，或文件路径换行分隔，或图片落盘路径
  preview: string;
  pinned: boolean;
  createdAt: string;
  badge: string;        // "link" | "json" | "other"
}

interface ClipboardFilter {
  pinnedOnly?: boolean;
  badge?: string;
}

interface ClipboardConfig {
  captureText: boolean;
  captureImage: boolean;
  captureFiles: boolean;
  maxTextChars: number;
  ignorePatterns: string[];
  hotkey: string;
}
```

---

## 10. `media` — 图片与二维码

```ts
interface MediaAPI {
  image: {
    compress(opts: {
      path: string;
      mode: "quality" | "size" | "lossless";
      quality?: number;        // 1-100
      maxWidth?: number;
      maxHeight?: number;
      format?: "jpeg" | "png" | "webp";
      outputPath?: string;
    }): Promise<CompressionResult>;
    info(path: string): Promise<ImageInfo>;           // 尺寸/格式/体积
    readPixels(path: string): Promise<ImagePixels>;   // 原始像素（供预览/裁剪）
    export(path: string, opts: { format: string; outputPath: string }): Promise<string>;
  };

  qr: {
    generate(text: string, opts?: { ecc?: "L" | "M" | "Q" | "H"; margin?: number }): Promise<QrMatrix>;
    savePng(text: string, targetDir: string, opts?: { size?: number }): Promise<string>;  // 返回 PNG 路径
    scanImage(path: string): Promise<string>;          // 图片识别，返回文本
    scanImageInput(rawPath: string): Promise<{ text: string; path: string }>;
  };
}

interface CompressionResult {
  inputPath: string;
  outputPath: string;
  inputSize: number;
  outputSize: number;
  ratio: number;       // 0-1，越小压缩越狠
  elapsedMs: number;
}

interface ImageInfo {
  width: number;
  height: number;
  format: string;
  size: number;
}

interface ImagePixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}

interface QrMatrix {
  size: number;
  matrix: Uint8Array;   // 0/1
}
```

---

## 11. `data` — 纯数据处理

> 无副作用、无持久化的纯计算，供 JSON 解析、哈希、编解码等场景。

```ts
interface DataAPI {
  json: {
    parse(text: string): Promise<unknown>;
    stringify(value: unknown, opts?: { indent?: number }): Promise<string>;
    validate(text: string): Promise<{ valid: boolean; error?: string }>;
    format(text: string, opts?: { indent?: number; sortKeys?: boolean }): Promise<string>;
    minify(text: string): Promise<string>;
    query(value: unknown, path: string): Promise<unknown>;   // JSONPath / dot 语法
    diff(a: unknown, b: unknown): Promise<JsonDiff>;         // P1 可选
  };
  hash: {
    md5(data: string | Uint8Array): Promise<string>;
    sha1(data: string | Uint8Array): Promise<string>;
    sha256(data: string | Uint8Array): Promise<string>;
  };
  text: {
    base64Encode(data: string | Uint8Array): Promise<string>;
    base64Decode(text: string): Promise<Uint8Array>;
    urlEncode(text: string): Promise<string>;
    urlDecode(text: string): Promise<string>;
    truncate(text: string, maxChars: number): Promise<string>;
  };
}

interface JsonDiff {
  additions: number;
  deletions: number;
  changes: number;
}
```

---

## 12. `proc` — 进程执行

> 供快速启动脚本、API 前后置脚本等场景。同步/异步、PTY、环境变量、超时、取消。

```ts
interface ProcAPI {
  run(opts: {
    cmd: string;                 // 可执行文件或 shell 命令
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    shell?: boolean;             // 是否经 shell 解释（默认 false）
    timeoutMs?: number;
    signal?: AbortSignal;
    stdin?: string;
  }): Promise<ProcResult>;

  spawn(opts: {
    cmd: string;
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    pty?: boolean;               // 交互式终端
    cols?: number;
    rows?: number;
  }): Promise<ProcHandle>;

  // 便捷：打开路径 / URL
  openPath(path: string): Promise<void>;
  openUrl(url: string): Promise<void>;
  openWith(path: string, appId: string): Promise<void>;
}

interface ProcResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

interface ProcHandle {
  id: string;
  pid: number;
  write(data: string): Promise<void>;
  resize(cols: number, rows: number): Promise<void>;
  kill(signal?: string): Promise<void>;
  onData(cb: (chunk: string) => void): Promise<Dispose>;     // stdout
  onErrorData(cb: (chunk: string) => void): Promise<Dispose>;
  onExit(cb: (result: ProcResult) => void): Promise<Dispose>;
  close(): Promise<void>;   // 释放监听并终止（若仍在运行）
}
```

---

## 13. `net` — 网络

```ts
interface NetAPI {
  // 单次 HTTP 请求（供 API 调试器、Composer、上传）
  request(opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    query?: Record<string, string>;
    body?: string | Uint8Array;
    timeoutMs?: number;
    signal?: AbortSignal;
    followRedirects?: boolean;
    proxy?: string;              // 可选代理
    auth?: { type: "bearer" | "basic" | "apikey"; value: string };
  }): Promise<HttpResponse>;

  upload(opts: {
    url: string;
    files: { name: string; path: string; contentType?: string }[];
    fields?: Record<string, string>;
    headers?: Record<string, string>;
    onProgress?: (sent: number, total: number) => void;
    signal?: AbortSignal;
  }): Promise<HttpResponse>;

  // 网络环境
  interfaces(): Promise<NetworkInterface[]>;
  speed(): Promise<{ downloadBps: number; uploadBps: number }>;
  addresses(): Promise<{ localIp: string; publicIp: string | null }>;
  detectLanIp(): Promise<string | null>;
}

interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  bodyBytes: Uint8Array;
  elapsedMs: number;
  finalUrl: string;
}

interface NetworkInterface {
  name: string;
  address: string;
  isUp: boolean;
}
```

---

## 14. `download` — 下载管理器

> 能力范围：任务 CRUD、断点续传、多段、限速、定时、分类、导入导出。
> **能力来源**：`qingqi-download-helper` 进程（重引擎）。下载引擎在独立 helper 中运行，插件通过本命名空间调用，宿主内部路由到 helper RPC。

```ts
interface DownloadAPI {
  add(opts: {
    url: string;
    saveDir?: string;
    fileName?: string;
    headers?: Record<string, string>;
    scheduledAt?: string;        // 定时任务 ISO 时间
    priority?: number;
  }): Promise<DownloadTask>;

  addFromText(text: string): Promise<DownloadTask[]>;   // 从多行文本批量解析 URL
  start(taskId: string): Promise<void>;
  pause(taskId: string): Promise<void>;
  resume(taskId: string): Promise<void>;
  cancel(taskId: string): Promise<void>;
  remove(taskId: string): Promise<void>;
  retry(taskId: string): Promise<void>;

  startAll(): Promise<number>;
  pauseAll(): Promise<void>;
  resumeAll(): Promise<void>;
  clear(opts?: { completed?: boolean; failed?: boolean }): Promise<number>;

  get(taskId: string): Promise<DownloadTask | null>;
  list(opts?: { category?: FileCategory; status?: TaskStatus }): Promise<DownloadTask[]>;
  progress(taskId: string): Promise<{ downloaded: number; total: number; percent: number }>;

  settings: {
    get(): Promise<DownloadSettings>;
    set(patch: Partial<DownloadSettings>): Promise<DownloadSettings>;
  };

  stats(): Promise<DownloadStats>;
  taskCounts(): Promise<TaskCounts>;

  exportHistory(): Promise<string>;                 // JSON
  importUrlsJson(json: string): Promise<DownloadTask[]>;
  importUrlsText(text: string): Promise<DownloadTask[]>;

  onChanged(cb: (tasks: DownloadTask[]) => void): Promise<Dispose>;
}

type TaskStatus = "pending" | "running" | "paused" | "completed" | "failed" | "canceled";
type FileCategory = "video" | "audio" | "image" | "document" | "archive" | "program" | "other";

interface DownloadTask {
  id: string;
  url: string;
  fileName: string;
  savePath: string;
  fileSize: number | null;
  downloaded: number;
  status: TaskStatus;
  category: FileCategory;
  errorMsg: string;
  speedBps: number;
  createdAt: string;
  updatedAt: string;
  scheduledAt: string;
  priority: number;
}

interface DownloadSettings {
  saveRoot: string;
  maxConcurrent: number;
  speedLimitKbps: number;
  timeoutSecs: number;
  retryLimit: number;
  proxyUrl: string;
  userAgent: string;
  referer: string;
  cookie: string;
  customHeaders: string;
  segmentCount: number;
}

interface DownloadStats { total: number; running: number; done: number; failed: number; }
interface TaskCounts { total: number; active: number; completed: number; failed: number; }
```

---

## 15. `window` — 窗口与分离

```ts
interface WindowAPI {
  open(opts: {
    id?: string;
    title?: string;
    width?: number;
    height?: number;
    minWidth?: number;
    minHeight?: number;
    resizable?: boolean;
    alwaysOnTop?: boolean;
    frame?: "none" | "default";
    url?: string;            // 渲染 URL（非插件窗口场景）
  }): Promise<WindowHandle>;

  openPluginWindow(pluginId: string, opts?: WindowOptions): Promise<WindowHandle>;
  close(id?: string): Promise<void>;      // 缺省关当前窗口
  focus(id?: string): Promise<void>;
  hide(id?: string): Promise<void>;
  show(id?: string): Promise<void>;

  // 「分离」：把内联画布升级为独立窗口（inline → window）
  detach(opts?: { width?: number; height?: number }): Promise<WindowHandle>;
  // 「归并」：把独立窗口降回内联画布（window → inline）
  attach(id?: string): Promise<void>;

  // 遮罩/防窥屏
  overlay(opts: { text?: string; opacity?: number }): Promise<Dispose>;
  overlayAll(opts?: { opacity?: number }): Promise<Dispose>;   // 全屏遮罩

  onClose(cb: (id: string) => void): Promise<Dispose>;
}

interface WindowHandle {
  id: string;
  setTitle(title: string): Promise<void>;
  setSize(w: number, h: number): Promise<void>;
  setAlwaysOnTop(on: boolean): Promise<void>;
  close(): Promise<void>;
}

interface WindowOptions {
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  resizable?: boolean;
  alwaysOnTop?: boolean;
}
```

> **分离/归并**：`detach` 把当前内联画布转独立窗口（状态迁移，不丢失）；`attach` 反向把窗口降回内联画布。这是「内联为中心」范式下，用户在「轻量内联」与「专注窗口」之间切换的通道。

---

## 16. `notify` — 通知

```ts
interface NotifyAPI {
  show(opts: {
    title: string;
    body?: string;
    icon?: string;
    timeoutMs?: number;
    actions?: { id: string; label: string }[];
  }): Promise<NotificationHandle>;

  onAction(cb: (actionId: string) => void): Promise<Dispose>;
}

interface NotificationHandle {
  id: string;
  close(): Promise<void>;
}
```

---

## 17. `hotkey` — 全局快捷键

```ts
interface HotkeyAPI {
  register(opts: {
    accelerator: string;       // "CmdOrCtrl+Shift+C"
    action: string;            // 触发命令 id 或插件动作 id
  }): Promise<HotkeyHandle>;

  set(opts: { shortcutId: string; accelerator: string; enabled: boolean }): Promise<void>;
  restore(shortcutId: string): Promise<void>;
  list(): Promise<ShortcutView[]>;
  normalize(accelerator: string): Promise<string | null>;

  onTrigger(cb: (accelerator: string) => void): Promise<Dispose>;
}

interface HotkeyHandle {
  id: string;
  unregister(): Promise<void>;
}

interface ShortcutView {
  id: string;
  accelerator: string;
  enabled: boolean;
  scope: "global" | "app";
  target: string;
  editable: boolean;
}
```

---

## 18. `tray` — 托盘

> 托盘是**单例**，归基座。插件通过 `contribute` 贡献菜单项，不能自行创建托盘图标。

```ts
interface TrayAPI {
  setIcon(assetPath: string): Promise<void>;
  setTooltip(text: string): Promise<void>;
  setMenu(items: TrayMenuItem[]): Promise<void>;
  showPopup(): Promise<void>;
  closePopup(): Promise<void>;
  onItemClick(cb: (itemId: string) => void): Promise<Dispose>;
}

interface TrayMenuItem {
  id: string;
  label: string;
  icon?: string;
  enabled?: boolean;
  checked?: boolean;
  type?: "normal" | "separator" | "checkbox";
  children?: TrayMenuItem[];
}
```

---

## 19. `settings` — 设置

> 全局设置中心 + 插件自身设置。

```ts
interface SettingsAPI {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  patch(patch: Record<string, unknown>): Promise<void>;
  subscribe(cb: (patch: Record<string, unknown>) => void): Promise<Dispose>;
}
```

> 插件自身设置用 `qingqi.store`（自动隔离）。`qingqi.settings` 是全局设置（主题、快捷键、自启等），所有插件均可读写。

---

## 20. `commands` — 命令注册与功能入口

> 插件向启动器注册/提供命令，参与统一排序与上下文打分。静态功能入口在 manifest 的 `contributes.features` 声明，动态命令通过 `commands.provide` 运行时注册。

```ts
interface CommandsAPI {
  provide(commands: CommandDescriptor[]): Promise<void>;
  remove(commandIds: string[]): Promise<void>;
  list(): Promise<CommandDescriptor[]>;
  onInvoke(cb: (invocation: CommandInvocation) => void): Promise<Dispose>;
}

interface CommandDescriptor {
  id: string;               // 稳定 id，如 "com.qingqi.quick-launch.open"
  title: string;
  subtitle?: string;
  keywords?: string[];
  cmds?: string[];          // 触发指令（对齐 uTools 的 cmds；中文自动支持拼音/首字母）
  prefixes?: string[];
  icon?: string;
  kind: "app" | "plugin" | "action";
  activation: {
    type: "open" | "run";
    pluginId?: string;
    actionId?: string;
    payload?: string;
  };
  recommendMatchers?: { kind: ContextKind; boost: number }[];
  weight?: number;          // 排序权重（宿主最终决定排序）
}

type ContextKind = "clipboard" | "text" | "json" | "base64" | "timestamp" | "url" | "file" | "image" | "imageFile" | "window";

interface CommandInvocation {
  activation: CommandDescriptor["activation"];
  inputBody: string;        // 用户输入（已剥离前缀）
  context?: {
    inputKinds: ContextKind[];
    clipboardPayload?: ClipboardPayload;
  };
}
```

> **`features` vs `commands`**：`contributes.features` 是 manifest 里的**静态功能入口**（对齐 uTools 的 `features`，每个 feature 有独立 `cmds`），在 discovered 阶段写入命令目录、**不加载 JS** 即可被搜到；`commands.provide` 是**运行时动态命令**（在 `activate` 里注册），两者共用 `CommandDescriptor` 结构，统一进命令目录、统一排序。

### 20.1 输入源自动识别（对齐 uTools）

启动器对用户输入/剪贴板自动识别类型，驱动 feature 路由与上下文打分：

| ContextKind | 识别依据 | 示例 |
|---|---|---|
| `json` | 合法 JSON | `{"a":1}` |
| `base64` | base64 编码文本 | `aGVsbG8=` |
| `timestamp` | 时间戳（秒/毫秒） | `1700000000` |
| `url` | URL 前缀 | `https://...` |
| `file` | 拖入文件/文件夹 | — |
| `image` | 截图/图片（剪贴板或粘贴） | — |
| `window` | 当前活动窗口 | 标题/进程匹配 |
| `text` | 其余文本 | 默认 |

剪贴板 5 秒内有新内容时，唤起启动器**自动粘贴**到输入框（对齐 uTools 的自动粘贴）。非空输入时剪贴板内容不参与打分（安全语义，见 platform §安全）。

---

## 21. `events` — 事件总线

> 跨插件/宿主事件发布订阅。

```ts
interface EventsAPI {
  publish(topic: string, payload?: unknown): Promise<void>;
  subscribe(topic: string, cb: (payload: unknown) => void): Promise<Dispose>;
  once(topic: string, cb: (payload: unknown) => void): Promise<Dispose>;
}

interface Dispose {
  (): void;
}
```

---

## 22. `display` — 显示优化

> **能力来源**：`qingqi-display-helper` 进程。显示模式快照/切换/还原涉及系统级显示控制，在 helper 中运行。

```ts
interface DisplayAPI {
  snapshot(): Promise<DisplaySnapshot>;
  install(displayId: number): Promise<void>;
  uninstall(vendorId: number, productId: number): Promise<void>;
  applyMode(displayId: number, mode: DisplayModeKey): Promise<void>;
  restoreMode(displayId: number, mode: DisplayModeKey): Promise<void>;
}

interface DisplaySnapshot {
  displays: DisplayInfo[];
}

interface DisplayInfo {
  id: number;
  name: string;
  vendorId: number;
  productId: number;
  modes: DisplayModeKey[];
  currentMode?: DisplayModeKey;
}

interface DisplayModeKey {
  width: number;
  height: number;
  refreshRate: number;
}
```

---

## 23. `proxy` — 系统代理

> **能力来源**：`qingqi-proxy-helper` 进程。代理服务、CA 证书管理在 helper 中运行。

```ts
interface ProxyAPI {
  start(opts?: { port?: number }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<ProxyStatus>;

  system: {
    get(): Promise<SystemProxyConfig>;
    set(cfg: SystemProxyConfig): Promise<void>;
    clear(): Promise<void>;
  };

  ca: {
    ensure(): Promise<CertificateStatus>;
    certPem(): Promise<string>;
    certDer(): Promise<Uint8Array>;
    certFilePath(): Promise<string>;
    status(): Promise<CertificateStatus>;
    checkInstalled(): Promise<boolean>;
    installCommand(): Promise<string | null>;
  };
}

type ProxyStatus = "stopped" | "running";

interface SystemProxyConfig {
  http?: string;
  https?: string;
  socks?: string;
  enabled: boolean;
}

interface CertificateStatus {
  generated: boolean;
  installed: boolean;
  path: string;
}
```

---

## 24. `capture` — HTTP 抓包

> **能力来源**：`qingqi-proxy-helper` 进程（与 `proxy` 共用）。会话捕获、规则引擎在 helper 中运行。

```ts
interface CaptureAPI {
  start(port?: number): Promise<void>;
  stop(): Promise<void>;
  isRunning(): Promise<boolean>;
  port(): Promise<number | null>;

  // 会话与记录
  sessions(query?: { filter?: string; limit?: number }): Promise<CapturedExchange[]>;
  get(id: number): Promise<CapturedExchange | null>;
  clear(): Promise<number>;
  exportHar(): Promise<string>;
  importHar(json: string): Promise<number>;

  // 规则：重写 / 限速 / Mock / 断点
  rewrite: {
    list(): Promise<RewriteRule[]>;
    add(rule: RewriteRule): Promise<void>;
    update(rule: RewriteRule): Promise<void>;
    remove(id: number): Promise<void>;
  };
  throttle: {
    set(preset: ThrottlePreset | null): Promise<void>;
    get(): Promise<ThrottlePreset | null>;
  };
  mock: {
    list(): Promise<MockRule[]>;
    add(rule: MockRule): Promise<void>;
    update(rule: MockRule): Promise<void>;
    remove(id: number): Promise<void>;
    setEnabled(id: number, enabled: boolean): Promise<void>;
  };
  breakpoint: {
    set(id: number, enabled: boolean): Promise<void>;
    list(): Promise<BreakpointRule[]>;
  };

  // Composer
  compose(opts: { method: string; url: string; headers?: Record<string, string>; body?: string }): Promise<ComposedResponse>;

  onExchange(cb: (exchange: CapturedExchange) => void): Promise<Dispose>;
}

interface CapturedExchange {
  id: number;
  method: string;
  url: string;
  status: number;
  contentType: string;
  requestHeaders: Record<string, string>;
  requestBody: string;
  responseHeaders: Record<string, string>;
  responseBody: string;
  durationMs: number;
  timestamp: string;
}

interface RewriteRule { id: number; pattern: string; replacement: string; enabled: boolean; }
interface MockRule { id: number; pattern: string; response: { status: number; headers?: Record<string, string>; body: string }; enabled: boolean; }
interface BreakpointRule { id: number; pattern: string; enabled: boolean; }
type ThrottlePreset = "off" | "2g" | "3g" | "4g" | "slow" | "custom";

interface ComposedResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  elapsedMs: number;
}
```

---

## 25. `remote` — SSH / SFTP / FTP

> **能力来源**：`qingqi-remote-helper` 进程。SSH/SFTP/FTP 协议栈、终端、文件传输在 helper 中运行。

```ts
interface RemoteAPI {
  profiles: {
    list(): Promise<Profile[]>;
    get(id: number): Promise<Profile | null>;
    create(draft: ProfileDraft): Promise<Profile>;
    update(id: number, draft: ProfileDraft): Promise<Profile>;
    remove(id: number): Promise<boolean>;
  };

  connect(profileId: number): Promise<SessionId>;
  close(sessionId: string): Promise<void>;

  // 会话快照
  sessionSummary(sessionId: string): Promise<SessionSummary | null>;
  sessionSnapshot(sessionId: string): Promise<SessionSnapshot | null>;

  // 终端
  terminal: {
    sendInput(sessionId: string, data: string): Promise<void>;
    snapshot(sessionId: string): Promise<TerminalFrame | null>;
    resize(sessionId: string, cols: number, rows: number): Promise<void>;
    scroll(sessionId: string, delta: number): Promise<void>;
    scrollToBottom(sessionId: string): Promise<void>;
    onOutput(cb: (frame: TerminalFrame) => void): Promise<Dispose>;
  };

  // 远程文件系统
  fs: {
    list(sessionId: string, path: string): Promise<RemoteEntry[]>;
    read(sessionId: string, path: string): Promise<string>;
    write(sessionId: string, path: string, content: string): Promise<void>;
    mkdir(sessionId: string, path: string): Promise<void>;
    rename(sessionId: string, path: string, newPath: string): Promise<void>;
    remove(sessionId: string, path: string, isDir: boolean): Promise<void>;
    exists(sessionId: string, path: string): Promise<boolean>;
  };

  // 传输
  transfer: {
    download(sessionId: string, remotePath: string, localPath: string): Promise<void>;
    upload(sessionId: string, localPath: string, remotePath: string): Promise<void>;
    list(sessionId: string): Promise<TransferTask[]>;
    onProgress(cb: (task: TransferTask) => void): Promise<Dispose>;
  };
}

type SessionId = string;

interface Profile {
  id: number;
  name: string;
  protocol: "ssh" | "ftp" | "ftps";
  host: string;
  port: number;
  auth: { username: string; method: "password" | "key" | "agent"; password?: string; keyPath?: string };
  advanced?: {
    connectionTimeoutSecs: number;
    keepaliveIntervalSecs: number;
    keepaliveMax: number;
    tcpNoDelay: boolean;
  };
}

interface ProfileDraft {
  name: string;
  protocol: "ssh" | "ftp" | "ftps";
  host: string;
  port: number;
  auth: { username: string; method: "password" | "key" | "agent"; password?: string; keyPath?: string };
}

interface SessionSummary { id: string; profileId: number; status: string; cwd: string; }
interface SessionSnapshot { id: string; terminal: TerminalFrame; transfers: TransferTask[]; }

interface TerminalFrame {
  sessionId: string;
  cols: number;
  rows: number;
  lines: string[];
  cursor: { x: number; y: number };
}

interface RemoteEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
}

interface TransferTask {
  id: string;
  sessionId: string;
  direction: "download" | "upload";
  remotePath: string;
  localPath: string;
  total: number;
  transferred: number;
  status: "pending" | "running" | "completed" | "failed";
  errorMsg: string;
}
```

---

## 26. `i18n` — 国际化

```ts
interface I18nAPI {
  t(key: string, params?: Record<string, string>): Promise<string>;
  locale(): Promise<string>;
  setLocale(locale: string): Promise<void>;
  extend(bundle: Record<string, string>): Promise<void>;  // 插件追加翻译
}
```

---

## 27. 插件定义（`definePlugin`）

```ts
import { qingqi } from "@qingqi/sdk";

export default definePlugin({
  id: "com.qingqi.quick-launch",
  manifest: {
    name: "快速启动",
    description: "系统命令与常用动作快速执行",
    icon: "asset://icon.svg",
    keywords: ["快速", "启动", "脚本"],
    prefixes: ["ql", "quick"],
    type: "jsx",              // "jsx"（默认，纯 JSX）| "ui-helper"（UI + helper，P3）| "template"（模板插件，低门槛）
    form: "inline",           // "inline"（默认，内联画布）| "window"（独立窗口/分离后）| "background"（无 UI）
    background: false,        // true=宿主启动时拉起常驻后台服务，与窗口/内联生命周期解耦（见 §28.4）
    window: {
      width: 1120, height: 720,
      minWidth: 980, minHeight: 640,
      multiple: false,        // false=单例（重复 open 聚焦）| true=多开
      level: "normal",        // 浮层级别，只管窗口高度：normal（默认）| floating | aboveDock
      overFullscreen: false,  // 是否显示在其他 App 的全屏软件之上；默认 false，仅启动器/剪贴板这类全局入口开启
      idleTimeoutSecs: 300,   // 窗口全部关闭后空闲回收时间；0=立即，-1=不回收（见平台文档 §7.4.5）
    },
    inline: {
      defaultHeight: 320,     // 内联画布默认高度（可 setExpandHeight 动态调整）
    },
    restore: "windows",       // "full" | "windows" | "none"：session 快照恢复级别（见平台文档 §7.4.2）
  },
  contributes: {
    features: [               // 功能入口（对齐 uTools 的 features）
      { id: "open", title: "快速启动", keywords: ["运行"] },
    ],
  },
  async activate(ctx) {
    // 注册动态命令、启动会话级任务
  },
  async startBackground(ctx) {
    // 仅 manifest.background=true 时宿主启动调用一次；窗口开关不影响
  },
  async stopBackground(ctx) {
    // 宿主退出 / 插件被禁用时清理监听、定时器
  },
  async render(ctx) {
    // 返回 TSX（渲染进内联画布，或分离后的窗口）
  },
  async snapshot(ctx) {
    // 可选：返回可序列化状态快照（restore != "none" 时启用）
    return { windows: [], sessions: [], custom: {} };
  },
  async restore(ctx, snap) {
    // 可选：宿主重启后恢复
  },
  async deactivate(ctx) {
    // 释放订阅、句柄
  },
});

interface PluginContext {
  qingqi: typeof qingqi;
  id: string;
  inline: InlineHandle | null;  // inline/template 形态时非空（画布尺寸、输入联动）
  window: WindowHandle | null;  // window 形态（分离后）时非空；inline/background 为 null
}
```

> **形态反转**：`form` 默认从「窗口」改为 **`inline`（内联画布）**。插件默认渲染进启动器内联画布，用户「分离」后才成为独立窗口。这是对齐 uTools 的关键变化。

### 28.2 manifest 字段速查

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✅ | 反向域名，全局唯一，只增不改 |
| `name` / `description` / `icon` / `keywords` / `prefixes` | ✅ | 元数据与搜索 |
| `type` | — | `"jsx"`（默认）\| `"template"`（模板插件）\| `"ui-helper"`（P3） |
| `form` | — | `"inline"`（默认）\| `"window"` \| `"background"` |
| `background` | — | `true` 时宿主启动时拉起常驻服务（调用 `startBackground`），与窗口生命周期无关；`form:"background"` 隐式视为 `true` |
| `inline` | — | 内联画布默认高度等（`defaultHeight`） |
| `window` | — | 窗口尺寸、`multiple`（多开/单例）、`level`（浮层级别）、`overFullscreen`（是否覆盖其他 App 全屏，默认 `false`）、`idleTimeoutSecs`（空闲回收） |
| `restore` | — | `"windows"`（默认）\| `"full"` \| `"none"`：session 快照恢复级别 |
| `helper` | — | `type: "ui-helper"` 时，声明自带 helper（P3） |
| `template` | — | `type: "template"` 时，声明模式与回调（见 28.3） |
| `contributes.features` | — | 静态功能入口元数据（不加载即可搜到） |

### 28.3 模板插件（`type: "template"`，低门槛）

> 对齐 uTools 的 `window.exports` 模板插件机制：**不写 JSX**，只声明模式 + 填数据 + 给回调，宿主负责渲染。目标是让非前端开发者也能出插件。`template` 插件渲染进内联画布（等价 uTools 模板内联在搜索框）。

```ts
export default definePlugin({
  id: "com.example.currency",
  manifest: {
    name: "汇率换算",
    description: "货币转换",
    icon: "asset://icon.svg",
    type: "template",
    form: "inline",
    template: {
      mode: "list",          // "none" | "list" | "doc"
      // 每个 feature 一个模板回调，键对应 contributes.features[].id
    },
  },
  contributes: {
    features: [
      { id: "convert", title: "汇率换算", cmds: ["汇率", "hl", "currency"] },
    ],
  },
  // 模板回调：宿主按 mode 渲染，插件只提供数据与回调
  template: {
    "convert": {
      mode: "list",
      // 进入 feature 时调用，返回列表数据
      enter: async (action) => {
        // action = { code, type, payload }
        const input = action.payload;      // 用户输入（如 "100 usd"）
        const rows = await convertCurrency(input);
        return rows.map(r => ({
          title: r.result,
          description: r.from + " → " + r.to,
          icon: "asset://flag.svg",
        }));
      },
      // 用户选中某项时调用
      select: async (action, item) => {
        await qingqi.clipboard.writeText(item.title);
        await qingqi.notify.show({ title: "已复制", body: item.title });
      },
    },
  },
});
```

**三种模板模式**：

| `mode` | 说明 | 回调 | 适用 |
|---|---|---|---|
| `none` | 无 UI，进入即执行 | `enter(action)` | 一键动作（翻译选中文本、上传截图） |
| `list` | 列表：提供数据源，宿主渲染列表 | `enter(action)` 返回行 + 可选 `select(action, item)` | 查词、换算、结果列表 |
| `doc` | 文档展示：渲染富文本/markdown | `enter(action)` 返回 markdown 字符串 | 帮助、说明、命令手册 |

**回调参数**（对齐 uTools 的 action）：

```ts
interface TemplateAction {
  code: string;          // 触发该模板的 feature.id
  type: string;          // 触发方式（"text" | "files" | "img" | "regex" | "window" | "over"）
  payload: string;       // 输入正文 / 文件路径 / 图片 base64 / 匹配文本
}

interface TemplateListItem {
  title: string;         // 必填，列表标题
  description?: string;  // 副标题
  icon?: string;         // asset:// 图标
}
```

> **设计要点**：
> - `template` 与 `inline`/`window` 正交——它是「开发范式」（不写 JSX），默认渲染进内联画布，也可声明 `form: "window"` 让宿主在窗口里渲染模板。
> - 模板回调在宿主上下文执行，**只能调 `qingqi.*` 宿主 API**，不能访问 DOM/JSX——这是「低门槛」与「简单可控」的来源。
> - 复杂 UI 需求仍走 `type: "jsx"` 的 `render()`，模板只覆盖「列表/文档/无 UI」这三类高频简单场景。

### 28.1 三类插件形态（按实现方式）

| 形态 | `manifest.type` | 能力来源 | 阶段 |
|---|---|---|---|
| 纯 JSX 插件 | `"jsx"`（默认，可省略） | 只调 `qingqi.*`（宿主 API 内建 + 官方 helper 通道） | P0 起 |
| 模板插件 | `"template"` | 只填数据 + 回调，宿主渲染（见 28.3） | P0 起 |
| UI + helper 插件 | `"ui-helper"` | JSX 界面 + 自带 helper 进程（`manifest.helper`） | P3 预留 |

**UI + helper 插件（P3 预留设计）**——第三方插件若需自带 native 引擎：

```ts
export default definePlugin({
  id: "com.example.heavy",
  manifest: {
    type: "ui-helper",
    helper: {
      name: "com.example.heavy-engine",     // 全局唯一 helper 名
      binary: "helper/engine",              // 插件包内 helper 二进制相对路径
      version: "1.0.0",
      capabilities: ["engine.rpc", "engine.events"],
    },
    // ...
  },
  async activate(ctx) {
    // 启动自带 helper，拿到 RPC 句柄
    const h = await qingqi.engines.helper.spawn("com.example.heavy-engine", {
      // helper 二进制由宿主从插件包解包后定位，凭据走 env
    });
    h.onEvent((e) => { /* 处理引擎推送 */ });
  },
});
```

> **设计要点**：`qingqi.helper` 通道对「官方预装 helper」和「插件自带 helper」是**同一套接口**。区别仅在于：
> - 官方 helper 二进制在宿主 `helpers/` 目录，`spawn` 直接定位；
> - 插件自带 helper 二进制在插件包内，宿主解包后定位（P3 落地）。
>
> 因此接口层面**无需为第三方 helper 另造协议**，`HelperHandle.rpc` / `onEvent` / `close` 通用。P0–P2 只实现官方 helper 路径，`manifest.type: "ui-helper"` 与 `manifest.helper` 字段先定义、后落地。

---

### 28.4 常驻后台服务（对齐旧版 `manifest.background`）

`manifest.background: true` 的插件在**宿主启动时**调用一次 `startBackground(ctx)`，与窗口 / 内联会话完全解耦：启动器可以没显示、插件窗口可以没打开，服务照常运行（剪贴板采集就是样板）。未实现 `startBackground` 时回退调用 `activate`；宿主退出或插件被禁用时调用 `stopBackground(ctx)`（未实现则回退 `deactivate`），单个插件失败不会影响其他插件。

- `form: "background"`（无 UI 插件）隐式视为 `background: true`；有 UI 的插件可显式声明 `background: true` 同时保留窗口。
- 后台上下文的 `inline` / `window` 均为 `null`，用 `ctx.qingqi.*` 访问能力。
- 启动器可观察 `backgroundServices()` 状态（运行中与错误），设置 / 诊断页据此展示。

```tsx
definePlugin({
  id: "com.example.watcher",
  manifest: { name: "监听器", description: "常驻采集", icon: "zap", background: true },
  startBackground({ qingqi }) {
    timer = setInterval(() => qingqi.store.set("lastTick", Date.now()), 1000);
  },
  stopBackground() {
    clearInterval(timer);
  },
});
```

---

## 28. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| 1.6 | 2026-12-08 | 新增常驻后台服务：`manifest.background` 与 `startBackground` / `stopBackground` 生命周期（§28.4），宿主启动幂等拉起、退出清理，剪贴板插件改为后台采集 |
| 1.5 | 2026-12-08 | 能力下沉到 Rust：`qingqi-native` 新增 `Host` 模块（应用信息、系统打开/定位、文件树、进程执行、base64、时间戳），TS SDK 改为薄封装并统一抛 `HostError`；删除未实现的 `ai` 命名空间；`i18n.t` 接真实翻译表；`db.migrate` 实现版本化迁移；`proc.run` 支持环境变量；`fs.remove` 支持递归删除并报告真实错误；新增 `dispose()` 统一释放订阅；全部公开接口补齐 JSDoc 功能描述与示例 |
| 1.4 | 2026-12-07 | 移除权限校验与签名验证：删除 `E_DENIED` 错误码、`host.requestPermission/checkPermission`、§6 权限清单、`manifest.permissions` 与 `PluginContext.permissions`；§6 改为「安全立场（用户负责）」；明确插件接口不做权限/签名校验，用户对所用插件负全责 |
| 1.3 | 2026-12-07 | 对齐 uTools 范式：`form` 默认 `inline`（内联画布为中心，window 降为「分离」后形态）；`contributes.commands` 升级为 `contributes.features`（含 `cmds` 触发指令）；新增 `type: "template"` 模板插件（none/list/doc 模式）；`window` 新增 `detach`/`attach`（分离/归并）；`ContextKind` 扩充 `base64`/`timestamp`/`window`；新增输入源自动识别（§20.1） |
| 1.2 | 2026-12-07 | 新增 `qingqi.db`（SQL+对象双层）；`definePlugin` 增加 `form`/`window.multiple`/`window.idleTimeoutSecs`/`restore` 字段与 `snapshot`/`restore` 钩子、`InlineHandle` |
| 1.1 | 2026-12-07 | 引入 helper 进程分层：`download`/`display`/`proxy`/`capture`/`remote` 改为 helper 承载；新增 `qingqi.helper` 通道；插件支持 `type: "jsx"` / `"ui-helper"` 两类形态（ui-helper 为 P3 预留） |
| 1.0 | 2026-12-07 | 首次发布：23 个命名空间，覆盖内置与动态插件全部能力 + AI/系统能力预留 |
