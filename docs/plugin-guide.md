# 青柒插件开发指南

> 面向插件开发者。读完你能：理解插件**怎么运行**（原理），知道**能开发什么**（能力），并**动手写一个插件**（实战）。
> 契约细节见 [plugin-api.md](plugin-api.md)；架构分层见 [plugin-platform.md](plugin-platform.md)。

---

## 0. 一句话上手

一个青柒插件 = **一个 `.nshpkg` 包**，默认导出一个 `definePlugin({...})`，里面用 `qingqi.*` 原子接口读写系统能力、用 JSX 写界面。装进 `plugins/` 目录，启动器就能搜到、点击即**内联展示**（不另开窗）。

```tsx
// 一个完整的、可运行的最小插件
import { qingqi } from "@qingqi/sdk";

export default definePlugin({
  id: "com.example.hello",
  manifest: {
    name: "Hello",
    description: "最小示例插件",
    icon: "asset://icon.svg",
    keywords: ["hello", "示例"],
    cmds: ["hello", "hi"],           // 触发指令（对齐 uTools 的 cmds）
    form: "inline",                  // 默认内联画布（可不写）
  },
  contributes: {
    features: [{ id: "hello", title: "Hello 示例", cmds: ["hello"] }],
  },
  async render(ctx) {
    return (
      <view class="flex-1 items-center justify-center gap-3">
        <text class="text-2xl font-semibold">Hello, 青柒</text>
        <button onPress={() => qingqi.clipboard.writeText("hello")}>
          复制到剪贴板
        </button>
      </view>
    );
  },
});
```

> **核心变化**：青柒对齐 uTools——插件**默认内嵌在启动器画布**（`form: "inline"`），输入匹配后内联展示，想专注才「分离」成独立窗口。所以写一个「单面板即用」的工具，你甚至不用关心「窗口」这个概念。

---

## 1. 插件是什么

### 1.1 四层关系

```
你的插件（纯 TSX，装在 plugins/）
        │ 只 import
        ▼
qingqi 宿主 API 对象（@qingqi/sdk，宿主注入）
        │ 内部路由
        ├───────────────┬────────────────────┐
        ▼               ▼                    ▼
宿主内建能力         helper 进程             （P3 预留）
（轻量，进程内）     （重引擎，按需唤起）      UI+helper 插件
        │
        ▼
启动器内联画布（插件默认渲染在这里，可「分离」成窗口）
```

- **插件不打包任何宿主代码**，也不带 Rust。所有系统能力（文件、进程、网络、剪贴板、SSH…）都通过 `qingqi.*` 获得。
- **宿主 API 是「读时绑定」**：`@qingqi/sdk` 只是类型定义 + 运行时从 `globalThis.qingqi` 取宿主注入的单例，零副作用。
- **轻量能力在宿主内建**（`fs`/`clipboard`/`proc`/`net.request` 等），**重引擎在 helper 进程**（`remote`/`download`/`proxy`/`capture`/`display`）——但对你调用方式一致，都是 `qingqi.<namespace>.<verb>()`。
- **内联画布是默认渲染位置**（对齐 uTools）：你的插件默认嵌在启动器里，不是独立窗口。

### 1.1a 两类插件

| 类型 | 说明 | 阶段 |
|---|---|---|
| **纯 JSX 插件** | 只调 `qingqi.*`，`manifest.type: "jsx"`（默认）。这是绝大多数插件的写法 | P0 起 |
| **UI + helper 插件** | JSX 界面 + 自带 native 引擎（`manifest.type: "ui-helper"`）。第三方插件若需自带重引擎时用 | P3 预留 |

> 现阶段你只需写**纯 JSX 插件**。SSH、抓包、下载这些「重活」已由官方预装 helper 提供，你直接调 `qingqi.remote` / `qingqi.download` 即可，无需自己写 helper。「UI + helper」是将来给第三方插件自带引擎的扩展形态，接口已预留，本文 §8 有简述。

### 1.2 一个插件的构成

```
com.example.hello.nshpkg   （插件包，可解包）
├── manifest（id/名称/图标/命令元数据）
├── main.js                （编译产物，默认导出 definePlugin）
└── assets/icon.svg
```

### 1.3 插件能做什么

| 能力域 | 通过 | 示例 |
|---|---|---|
| 界面 | JSX 组件（内联画布 / 分离窗口）或模板（§8.2） | 表单、列表、文档 |
| 文件 | `qingqi.fs` | 读写真、选文件、监听目录 |
| 数据持久化 | `qingqi.store` / `qingqi.db` | 键值存储、关系型数据 |
| 剪贴板 | `qingqi.clipboard` | 读写、历史、监听 |
| 进程 | `qingqi.proc` | 跑命令、交互终端 |
| 网络 | `qingqi.net` | HTTP 请求、上传、网络环境 |
| 下载 | `qingqi.download`（helper） | 任务、断点续传、限速 |
| 系统 | `qingqi.app` / `qingqi.display`（helper） | 启动应用、开机自启、显示器 |
| 抓包 | `qingqi.proxy` / `qingqi.capture`（helper） | 代理、CA、会话、Mock、限速 |
| 远程 | `qingqi.remote`（helper） | SSH/SFTP/FTP 会话与传输 |
| 交互 | `qingqi.window` / `notify` / `hotkey` / `tray` | 分离窗口、通知、快捷键、托盘 |
| 图片/二维码 | `qingqi.media` | 压缩、二维码生成/识别 |
| 协作 | `qingqi.commands` / `events` / `settings` | 注册命令、事件总线、设置 |

> 标注 `（helper）` 的能力由**独立 helper 进程**承载（SSH 协议栈、抓包代理、下载引擎、显示控制）。对你来说调用方式完全一样——`qingqi.engines.remote.connect()` 照写不误，只是底层跑在 helper 进程里。这些引擎不随宿主常驻，插件首次使用时才唤起，崩溃也不影响宿主。

完整接口见 [plugin-api.md](plugin-api.md)。

---

## 2. 插件怎么运行

### 2.1 生命周期：五个状态

```
discovered → registered → activating → active → inactive
```

| 状态 | 触发 | 发生了什么 |
|---|---|---|
| **discovered** | 启动扫描目录 | 读 manifest，校验 id/apiVersion |
| **registered** | 校验通过 | 命令进入目录，启动器可搜到，**但 JS 还没加载** |
| **activating** | 用户点命令 / 声明 startup | 加载 `.nshpkg`，执行模块顶层代码 |
| **active** | `activate()` 完成 | 可打开视图、处理命令；会话级任务 |
| **inactive** | `deactivate()` / 卸载 / 退出 | 释放订阅、定时器、句柄 |
| **background** | `manifest.background: true`，宿主启动时 | 调用一次 `startBackground()`，窗口未打开也常驻；退出调 `stopBackground()` |

> **关键**：`registered` 阶段不加载你的 JS。启动器能秒搜到你的功能入口，是因为只读了 manifest 里的静态元数据（`contributes.features`），真正加载发生在用户点击那一刻。这是启动器快的根本原因。

### 2.2 激活策略

| 策略 | 说明 | 适用 |
|---|---|---|
| `lazy` | 首次打开时加载 | 大多数窗口插件 |
| `startup` | 随宿主启动即激活（限后台插件） | 剪贴板监听、托盘网速 |
| `command` | 仅注册元数据，命令触发才加载 | 需要动态命令的插件 |

> `startup` 受 `background` 语义约束：只有声明 `background: true` 的插件允许 `startup`，避免一堆插件抢占启动时间。部分平台可通过钩子决定某些插件是否后台启动。

### 2.3 功能入口怎么被发现和排序

1. 你的 `contributes.features` 在 discovered 阶段写入**命令目录**（SQLite 持久化）。每个 feature 的 `cmds`（触发指令）自动支持中文拼音与首字母检索。
2. 启动器输入时，用 `score_with_context` 打分：字面命中（标题/关键字/cmds）+ 上下文意图（输入是 json？是 url？剪贴板是图片？——由**输入源自动识别**驱动）。
3. 再用 **frecency**（使用频率，半衰期 7 天）加权排序。

**你只需要提供元数据**（标题、关键字、`cmds`、`recommendMatchers`），排序权在宿主，插件之间不会互相打架。

> 系统已安装应用走**同一条打分轴**（这是 GPUI 版的做法，nsh 版逐条对齐）：应用先按名称 / 路径 / 别名 / 拼音做 `LIKE` 式预过滤，再和插件命令一起进 `sort_commands`。所以「safari」会把 Safari 顶上来，「safari 插件」这类组合词也不会因为分属两套分数而错位。跨种类同分时插件优先（`plugin → action → app`），你的功能入口不会被应用挤下去。

### 2.4 错误隔离

你的插件 `activate` / `render` / 命令处理**抛错不会拖垮宿主**——宿主捕获后记日志、跳过你的插件，管理器里标「加载失败」可重试。`activate` 有超时（约 5s）。所以放心写，但**别在插件里写同步长循环**，重活走 `qingqi.*` 原子接口（它们异步、跑在线程池）。

---

## 3. 宿主运行机制（实现视角）

> 本节面向想理解运行时内部实现的读者。写插件只需看 §2，这里说明排序、目录、事件、加载器背后的设计。

### 3.1 宿主运行时结构

```
┌─────────────────────────────────────────────────────────────┐
│  PluginHost（基座）                                          │
│  ┌───────────────┐  ┌───────────────┐  ┌────────────────┐  │
│  │ PluginManager │  │ CommandCatalog│  │ CommandUsage   │  │
│  │ (生命周期/句柄) │  │ (命令目录)     │  │ (frecency 排序) │  │
│  └──────┬────────┘  └──────┬────────┘  └───────┬────────┘  │
│         │                  │                    │           │
│  ┌──────▼──────────────────▼────────────────────▼────────┐  │
│  │  EventBus（跨插件事件广播）                            │  │
│  └────────────────────────────────────────────────────────┘  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  PluginLoader（加载器：BuildTimeLoader → RuntimeLoader）│  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘
```

### 3.2 命令排序设计

青柒的命令排序由三层权重叠加，目标是「既尊重使用习惯，又让上下文相关的插件主动浮现」：

```
total = keyword + (intent + clipboard_boost) × INTENT_WEIGHT + effective_frecency × USAGE_WEIGHT
INTENT_WEIGHT = 0.25
USAGE_WEIGHT  = 1.5
```

- **keyword**：字面命中分。`title-exact 120` / `title-prefix 105` / `title 90` / `keyword-exact 100` / `keyword 70` / `subtitle 45` / `prefix 130` / `prefix+text +80` / 显式前缀命中 `+240`。
- **intent**：插件声明的 `recommendMatchers` 命中输入类型（json/base64/timestamp/url/file/image/window…，由**输入源自动识别**检测）时的 boost 累加。
- **clipboard_boost**：插件对当前剪贴板快照做自身匹配返回的 boost，按 `plugin_id` 并入 intent 分。

排序键：`total DESC → kind 优先级（Plugin 0 < DynamicAction 1 < App 2）→ 标题`。

> 这套权重用单元测试锁定了手感（例如「小幅 keyword 差距不敌使用习惯」「纯意图不敌强 keyword」等边界），改动常量前需重跑测试确认。

### 3.3 命令目录与冷启动

命令目录采用「持久化 + 内存缓存」双轨：

- **持久化**：`command_catalog_entries` 表（`id / plugin_id / kind / command_json / search_text / sort_title`），启动器冷启动时**不加载任何插件**即可列出命令。
- **内存缓存**：`command_cache` 带 `valid` 标志，插件 register/deactivate 时 `invalidate_commands()` 失效重算。

```
冷启动：
  catalog_commands()  ← 从 SQLite 读目录（不触发插件加载）
  query_catalog_commands_with_clipboard(query)  ← 目录上直接打分排序

运行中：
  refresh_command_cache()  ← 内存缓存，插件 register/deactivate 时失效
  query_commands(query)    ← 动态插件懒收集 + 打分排序
```

命令目录在**发现阶段**扫描 manifest 后生成。命令结构为 `Command { id, plugin_id, title, subtitle, keywords, cmds, icon, kind, activation, usage_key, recommend_matchers }`。

### 3.4 使用统计（frecency）

命令使用频率按**半衰期 7 天**衰减：

```
new = old × λ^Δdays + 1.0        （写入时）
effective = frecency × λ^Δdays    （排序时）
λ = 0.5^(1/7) ≈ 0.9057
```

`usage_key` 规则：`app:<path>` / `plugin:<id>` / 动作 id。记录在后台执行器异步写，避免阻塞事件循环。

### 3.5 上下文打分

启动器打开时构造 `LauncherContext`：

```
LauncherContext {
  prefix,            // 命中的前缀（如 "json"）
  input_body,        // 剥离前缀后的输入
  input_kinds,       // 检测出的类型：text/json/base64/timestamp/url/file/image/imageFile/window
  clipboard_payload  // 当前剪贴板快照（Text/Image/Files）
}
```

**非空输入时，剪贴板内容绝不泄露给打分**——这是安全语义的硬约束。剪贴板 5 秒内有新内容时，唤起启动器自动粘贴到输入框（对齐 uTools 的自动粘贴）。

### 3.6 事件总线

跨插件事件采用单调递增的 revision 广播：

```
AppEventKind: FeatureChanged | CommandsChanged | JobsChanged | TrayClicked | TrayPopupShown | TrayPopupClosed
AppEvent: { revision, source, kind }
```

- `publish(source, kind) -> revision`（单调递增）
- `subscribe() -> 订阅句柄`（返回 `Dispose`）
- `last_event()` 取最近一次（供晚订阅者补拉）

当前插件与宿主同进程运行，事件总线用内存广播实现；接口不暴露实现细节，未来做进程隔离时可直接换跨进程通道而无需改插件代码。

### 3.7 错误隔离

```ts
async function callPlugin<T>(id: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    log.error(`plugin ${id} failed:`, err);
    throw new HostError("E_INTERNAL", /* ... */);
  }
}
```

- 单个插件的 `commands()` / `open()` / `handle_command()` / `activate()` 出错不影响其他插件，宿主捕获后记录日志、跳过该插件。
- `activate` 加超时（约 5s），超时视为激活失败，插件回退到 `registered` 态，管理器可重试。
- 插件内禁止同步长循环（lint 规则），重活走宿主原子接口（异步、线程池）。

---

## 4. 动态加载

### 4.1 加载器抽象

```ts
interface PluginLoader {
  load(id: string): Promise<PluginDefinition>;   // 加载 .nshpkg 模块，取默认导出
  unload(id: string): void;
}
```

两个实现，接口一致，插件代码无感：

| 实现 | 机制 | 阶段 |
|---|---|---|
| `BuildTimeLoader` | 构建期 `import()` 字面量 | P0（验证链路） |
| `RuntimeLoader` | `globalThis.__nsh_import("<id>", [])` | P1（spike 后启用） |

`PluginDefinition` 与 `definePlugin` 的产物一一对应（见 api 文档）：

```ts
interface PluginDefinition {
  id: string;
  manifest: Manifest;
  contributes?: { commands?: CommandDescriptor[] };
  activate?(ctx: PluginContext): Promise<void>;
  render?(ctx: PluginContext): JSX.Element;
  deactivate?(ctx: PluginContext): Promise<void>;
}
```

### 4.2 发现 → 登记 → 激活的时序

```
启动
 ├─ 扫描内置目录（剪贴板核心）+ 用户插件目录 + QINGQI_PLUGIN_DIR
 ├─ 逐个读 manifest，校验（id 唯一 / apiVersion / engines.nsh）
 ├─ 校验通过的 contributes.features → 写入命令目录（持久化）
 └─ 启动器可搜索，但插件 JS 未加载

用户点击命令
 ├─ RuntimeLoader.load(id) → 解包加载模块
 ├─ 取默认导出 PluginDefinition
 └─ activate(ctx) → 注册动态命令、启动后台任务
```

### 4.3 加载失败兜底

`load` 抛错 → 插件回 `registered` 态 + 标记「不兼容/加载失败」，管理器展示原因，可重试。**不影响其他插件**（错误隔离 §3.7）。

### 4.4 待 spike 验证的运行时问题

- [ ] `RuntimeLoader.load()` 用运行时字符串调用 `__nsh_import` 是否可行（bundler 只重写字面量）。
- [ ] 独立 `.nshpkg` 的 chunk 只依赖宿主 API `qingqi` 时能否正确解析。
- [ ] 多插件 chunk 模块名冲突如何处理（必要时单文件 chunk）。
- [ ] `unload` 后 QuickJS 模块表是否释放；不释放则「保留模块、只销毁实例」。

---

## 5. 开发一个插件

### 5.1 脚手架

```bash
nsh init plugin com.example.hello
# 目录结构：
#   nsh.json
#   src/index.tsx      # 默认导出 definePlugin
#   assets/icon.svg
```

> **本仓库的实际形态**：插件源码放在 `nsh-app/plugins/<id>/`，一个目录两个文件——
> `index.tsx` 写 `definePlugin`（manifest + contributes + render + snapshot），`view.tsx` 写界面组件；
> 宿主侧导入用相对路径 `../../src/sdk`（NSH 打包器不解析 tsconfig alias），
> 即 `import { definePlugin, createHostApi } from "../../src/sdk";`。
> 目录结构与 `.nshpkg` 包内结构一一对应，发布时打包成 `plugins/<id>.nshpkg` 即可。
> 内置插件（剪贴板 / 设置 / 关于 / 托盘）在 `nsh-app/src/builtin/`，与动态插件走同一套契约。
> 对外的 SDK 入口在 `packages/sdk/`（包名 `@qingqi/sdk`，`apiVersion = "1.0"`）。
> `manifest` 与 `features` 由 `scripts/gen-manifests.py` 抽到各插件的 `manifest.ts`，
> 作为元数据单一来源；改完清单后跑 `cd nsh-app && python3 ../scripts/gen-manifests.py` 重新生成。
> 插件元数据汇总在 `plugins/manifests.ts`，注册/搜索阶段只读它，不加载插件实现。

`nsh.json` 关键字段：

```json
{
  "name": "com.example.hello",
  "type": "plugin",
  "engines": { "nsh": "0.8.1" }
}
```

### 5.2 `definePlugin` 完整结构

```tsx
import { qingqi } from "@qingqi/sdk";

export default definePlugin({
  id: "com.example.hello",

  manifest: {
    name: "Hello",
    description: "示例插件",
    icon: "asset://icon.svg",
    keywords: ["hello", "示例"],
    cmds: ["hello", "hi"],           // 触发指令（对齐 uTools）
    form: "inline",                  // "inline"（默认，内联画布）| "window" | "background"
    background: false,               // true=宿主启动时拉起常驻服务（剪贴板采集的样板）
    inline: { defaultHeight: 320 },  // 内联画布默认高度
    window: { width: 640, height: 480, idleTimeoutSecs: 300 },
    restore: "windows",              // 工作区恢复级别
  },

  contributes: {
    features: [
      { id: "hello", title: "Hello 示例", cmds: ["hello"] },
    ],
  },

  async activate(ctx) {
    // 首次被打开时调用一次。注册动态命令、启动后台任务。
    await qingqi.commands.provide([
      { id: "hello.dynamic", title: "动态命令", cmds: ["dyn"] },
    ]);
  },

  async render(ctx) {
    // 返回插件的界面（JSX），渲染进内联画布（或分离后的窗口）。
    return <HelloView />;
  },

  async snapshot(ctx) {
    // 可选：返回可序列化状态，宿主退出/崩溃前会调用
    return { windows: [], sessions: [], custom: {} };
  },

  async restore(ctx, snap) {
    // 可选：宿主重启后恢复
  },

  async deactivate(ctx) {
    // 卸载/退出时调用。释放订阅、句柄。
  },
});
```

### 5.3 `PluginContext`（ctx 有什么）

```ts
interface PluginContext {
  qingqi: typeof qingqi;                 // 宿主 API 对象（与顶层 import 同一个）
  id: string;                            // 本插件 id
  inline: InlineHandle | null;           // inline/template 形态时非空（画布尺寸、输入联动）
  window: WindowHandle | null;           // window 形态（分离后）时非空
}
```

### 5.4 清单字段速查

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✅ | 反向域名，全局唯一，**只增不改**（改名 = 新插件） |
| `name` | ✅ | 显示名 |
| `description` | ✅ | 一句话说明（显示在启动器列表） |
| `icon` | ✅ | `asset://` 路径 |
| `keywords` | ✅ | 搜索关键词 |
| `cmds` | ✅ | 触发指令（中文自动支持拼音/首字母） |
| `type` | — | `"jsx"`（默认）\| `"template"`（模板插件）\| `"ui-helper"`（P3） |
| `form` | — | `"inline"`（默认）\| `"window"` \| `"background"` |
| `background` | — | `true` 时启动即拉起常驻服务（`startBackground`/`stopBackground`，见 plugin-api §28.4） |
| `inline` | — | 内联画布默认高度 `defaultHeight` |
| `window` | — | 窗口尺寸、`multiple`（多开/单例）、`idleTimeoutSecs`（空闲回收） |
| `restore` | — | `"windows"`（默认）\| `"full"` \| `"none"`：工作区恢复级别 |
| `contributes.features` | — | 静态功能入口元数据（不加载即可搜到） |

---

## 6. 安全立场（用户负责）

青柒插件**没有权限机制，也不验签**：

- 你的插件可以自由调用 `qingqi.*` 暴露的全部能力（文件、进程、网络、剪贴板、系统设置、helper 引擎），**宿主不拦截、不弹授权框、不返回 `E_DENIED`**。
- `.nshpkg` 插件包**不验签**——不校验签名、证书、来源，直接解包加载。
- **责任在使用插件的用户**：安装/启用某个插件，即表示用户信任该插件来源并接受其行为。

对插件开发者来说，这意味着：

- 你**不需要在 manifest 里声明 `permissions`**，也**不用担心「忘了声明导致调用被拒」**。
- 唯一要做的是：在插件说明里**如实告诉用户**你的插件会做什么（读文件、跑命令、联网等），让用户知情。
- 宿主仅提供**数据隔离**（`store`/`db`/`secrets` 按插件 id 隔离，插件间互不可见），这是工程组织手段，不是安全边界。

> 完整安全立场见 [plugin-platform.md](plugin-platform.md) §6。

---

## 7. 常用接口示例

### 7.1 读写键值存储

```ts
await qingqi.store.set("lastQuery", "hello");
const v = await qingqi.store.get<string>("lastQuery"); // "hello"
```

> `qingqi.store` 自动以插件 id 隔离，插件之间互不可见。

### 7.1a 使用数据库（关系型数据）

需要多字段过滤/排序/统计时用 `qingqi.db`（每个插件一个独立 SQLite）：

```ts
// 对象 API：适合列表类数据
const tasks = qingqi.db.collection<Task>("tasks");
await tasks.insert({ title: "下载 A", status: "running", size: 1024 });
const running = await tasks.find({ where: { status: "running" }, sort: { field: "size", dir: "desc" } });

// 受控 SQL：适合复杂查询 / 事务 / 迁移
await qingqi.db.sql.run("CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, msg TEXT, ts INTEGER)");
const rows = await qingqi.db.sql.query("SELECT * FROM logs WHERE ts > ?", [ts]);

await qingqi.db.sql.transaction(async (tx) => {
  await tx.run("INSERT INTO logs (msg, ts) VALUES (?, ?)", ["start", Date.now()]);
  await tx.run("INSERT INTO logs (msg, ts) VALUES (?, ?)", ["end", Date.now()]);
});
```

> `store`（键值）vs `db`（关系型）的取舍见 [plugin-api.md](plugin-api.md) §5.1。SQL 走参数绑定，表名自动加插件前缀隔离。

### 7.2 文件操作

```ts
const dir = await qingqi.fs.pluginDataDir();      // 本插件数据目录
await qingqi.fs.write(`${dir}/note.txt`, "内容");

const path = await qingqi.fs.pickFile({           // 打开文件选择器
  filters: [{ name: "图片", extensions: ["png", "jpg"] }],
});
```

### 7.3 剪贴板

```ts
const text = await qingqi.clipboard.readText();
await qingqi.clipboard.writeText("复制这段");

// 监听变化（返回 Dispose 用于取消）
const off = await qingqi.clipboard.onChanged((payload) => {
  console.log(payload.text ?? payload.imagePath ?? payload.filePaths);
});
```

### 7.4 跑进程

```ts
const r = await qingqi.proc.run({
  cmd: "echo",
  args: ["hi"],
});
console.log(r.stdout); // "hi\n"

// 交互式终端
const proc = await qingqi.proc.spawn({ cmd: "bash", pty: true });
await proc.onData((chunk) => console.log(chunk));
await proc.write("ls\n");
```

### 7.5 HTTP 请求

```ts
const res = await qingqi.net.request({
  method: "GET",
  url: "https://api.example.com/data",
  headers: { Authorization: "Bearer ..." },
});
console.log(res.status, res.body);
```

### 7.6 下载

```ts
const task = await qingqi.engines.download.add({ url: "https://.../file.zip" });
await qingqi.engines.download.start(task.id);
```

### 7.7 通知与快捷键

```ts
await qingqi.notify.show({ title: "完成", body: "任务已结束" });

const hotkey = await qingqi.hotkey.register({
  accelerator: "CmdOrCtrl+Shift+H",
  action: "com.example.hello.hello",
});
```

### 7.8 事件总线（跨插件）

```ts
await qingqi.events.publish("clipboard:changed", { id: 1 });
const off = await qingqi.events.subscribe("clipboard:changed", (payload) => {
  console.log(payload);
});
```

### 7.9 上下文推荐（让启动器主动推荐你的插件）

```ts
contributes: {
  features: [{
    id: "hello",
    title: "Hello",
    recommendMatchers: [
      { kind: "json", boost: 180 },   // 当输入/剪贴板是 JSON 时 +180
      { kind: "url", boost: 120 },    // 是 URL 时 +120
    ],
  }],
}
```

> 这样用户复制一段 JSON 打开启动器时，你的插件会因「意图命中」排到前面。输入源自动识别（json/base64/时间戳/文件/图片/窗口）驱动这套推荐。

---

## 8. 插件形态（内联为中心）

> 对齐 uTools：插件**默认内嵌在启动器画布**，`window` 是「分离」后的形态，不再是默认。

| 形态 | 说明 | 何时用 |
|---|---|---|
| `inline` | 启动器内联画布，**默认形态** | 绝大多数「单面板即用」工具（JSON 解析、二维码、换算…） |
| `window` | 独立窗口（从内联画布「分离」），统一外壳 | 需要长时、多面板、多开的工具 |
| `background` | 无 UI，后台常驻 | 剪贴板监听、托盘网速 |

**核心交互模型**：

```
唤起启动器 → 输入/拖文件/截图/剪贴板自动粘贴
   → 输入源自动识别（json/base64/时间戳/文件/图片/窗口）
   → 匹配 feature → 渲染进【内联画布】
   → 用户可「分离」成独立窗口
```

**三种形态的留存策略不同**（详见 [plugin-platform.md](plugin-platform.md) §7.4.5）：

| 形态 | 留存 | 说明 |
|---|---|---|
| `background` | 常驻 | 随宿主启动激活，除非禁用/内存压力不回收 |
| `window` | 空闲回收 | 窗口全关后计时，默认 5 分钟回收（`window.idleTimeoutSecs` 可配，`0`=立即，`-1`=常驻） |
| `inline` | 跟随启动器 | 不独立计时，随启动器打开/关闭而挂载/卸载 |

**inline 与 window 的关系**：inline **不独立开窗**，渲染进启动器预留画布（约 320px 弹层，`setExpandHeight` 可调），可与启动器输入联动（如 JSON 实时格式化）。用户点「分离」后转 window（`qingqi.window.detach()`），状态迁移不丢失；window 才支持多开（`window.multiple: true`）、独立焦点、独立留存计时。

### 8.2 模板插件（`type: "template"`，零 JSX 低门槛）

> 对齐 uTools 的 `window.exports`：**不会写 JSX 也能出插件**。只声明模式 + 填数据 + 给回调，宿主负责渲染。

**「汇率换算」模板插件示例**：

```ts
export default definePlugin({
  id: "com.example.currency",
  manifest: {
    name: "汇率换算",
    description: "货币转换",
    icon: "asset://icon.svg",
    type: "template",            // 关键：模板插件
  },
  contributes: {
    features: [{ id: "convert", title: "汇率换算", cmds: ["汇率", "hl"] }],
  },
  template: {
    "convert": {                 // 键 = feature.id
      mode: "list",              // "none" | "list" | "doc"
      enter: async (action) => { // 进入时返回列表数据
        const rows = await convertCurrency(action.payload);
        return rows.map(r => ({
          title: r.result,
          description: r.from + " → " + r.to,
        }));
      },
      select: async (action, item) => {  // 选中某项
        await qingqi.clipboard.writeText(item.title);
      },
    },
  },
});
```

**三种模式**：

| `mode` | 说明 | 你要提供的 |
|---|---|---|
| `none` | 无 UI，进入即执行 | `enter(action)` |
| `list` | 列表模式 | `enter(action)` 返回行 + 可选 `select(action, item)` |
| `doc` | 文档展示 | `enter(action)` 返回 markdown |

**模板回调的 `action`**：`{ code, type, payload }`，`type` 是触发方式（`text`/`files`/`img`/`regex`/`window`），`payload` 是输入正文/文件路径/图片。

> **什么时候用模板、什么时候用 JSX**：`list`/`doc`/无 UI 这三类简单场景用模板（省事、门槛低、宿主统一渲染保证一致性）；需要自定义交互、复杂布局、状态管理时，用 `type: "jsx"` 的 `render()` 写 JSX。两者可共存——一个插件可以既用 JSX 渲染主界面，又用 `template` 提供几个快速 feature。

### 8.3 补充：UI + helper 插件（P3 预留）

上面的「形态」讲的是**界面形态**（内联/窗口/后台）。与之正交的还有「**实现方式**」：你的插件能力是纯 JSX 调用，还是自带 helper 引擎。

| 实现方式 | `manifest.type` | 说明 |
|---|---|---|
| 纯 JSX | `"jsx"`（默认） | 只调 `qingqi.*`，最常用 |
| 模板 | `"template"` | 只填数据+回调，宿主渲染（见 §8.2） |
| UI + helper | `"ui-helper"` | JSX 界面 + 自带 native helper，通过 `qingqi.helper` 通道 RPC |

**UI + helper 插件示例（P3 才可用，现在只了解即可）**：

```ts
export default definePlugin({
  id: "com.example.heavy",
  manifest: {
    type: "ui-helper",
    helper: {
      name: "com.example.heavy-engine",
      binary: "helper/engine",        // 插件包内 helper 二进制
      version: "1.0.0",
    },
    // ...
  },
  async activate(ctx) {
    const h = await qingqi.engines.helper.spawn("com.example.heavy-engine");
    h.onEvent((e) => { /* 引擎推送 */ });
    await h.rpc("start", { /* 参数 */ });
  },
});
```

> 关键点：`qingqi.helper` 对「官方预装 helper」和「插件自带 helper」是**同一套接口**（`spawn`/`rpc`/`onEvent`/`close`）。所以第三方插件要扩展原生能力时，不需要新的协议——复用 helper 通道即可。P0–P2 你不需要关心这些，只用官方 helper 提供的 `qingqi.remote` / `qingqi.download` 等高层接口。

---

## 9. 打包与安装

```bash
nsh build                       # 产出 com.example.hello.nshpkg
```

安装：把 `.nshpkg` 放进插件目录（重启生效，或开发期 `fs.watch` 热重载）：

- macOS：`~/Library/Application Support/qingqi/plugins/`
- Windows：`%APPDATA%\qingqi\plugins\`

宿主启动时**不验签**，直接解包 → 校验兼容性（id / apiVersion / engines.nsh）→ 登记命令。不兼容的包会被拒绝并给出原因，不影响其他插件。

---

## 10. 开发注意清单（避坑）

1. **id 只增不改**：改名会当成新插件，历史数据/使用频率都会丢。
2. **不写同步长循环**：会卡住启动器（QuickJS 单上下文）。重活走 `qingqi.*` 异步接口。
3. **资源句柄要释放**：`subscribe`/`onXxx`/`spawn` 返回的句柄记得在 `deactivate` 里 `close()`，否则内存泄漏、热键/托盘冲突。
4. **如实告知用户插件行为**：接口不做权限/签名校验，用户负责；在插件说明里写清楚你的插件会读文件、跑命令、联网等，让用户知情。
5. **不依赖宿主内部实现**：只认 `qingqi.*` 契约，宿主重构不影响你。
6. **参数多用 options 对象**：单个对象便于后续加字段，不破坏旧插件。
7. **一调用一效果**：`download.add()` 只登记不开始，别指望它自动下载。

---

## 11. 关键不变量（实现验收标准）

以下语义是插件运行模型的硬约束，实现与回归测试都以此为准：

1. 排序公式与三个权重常量不变（`INTENT_WEIGHT=0.25`、`USAGE_WEIGHT=1.5`、半衰期 7 天）。
2. 冷启动不加载任何插件，靠命令目录即可搜索（启动 < 300ms）。
3. `registered` 阶段不加载 JS；点击才 `activate`。
4. 非空输入时剪贴板内容不泄露给打分。
5. 单插件错误不拖垮宿主；`activate` 超时可重试。
6. `close_idle` 只作用于非后台插件；后台插件 `shutdown` 才释放。
7. 命令 `usage_key` 规则不变（`app:<path>` / `plugin:<id>` / 动作 id）。

---

## 12. 待定决策

1. **`deactivate` 时机**：lazy 插件关窗后是立即回 `registered` 态（省内存），还是保留 `active`（再开快）？建议：关窗释放视图实例，模块保留，重复打开走已加载模块（快），除非内存压力才 `unload`。
2. **事件总线是否提前抽象跨进程**：当前同进程用内存广播；若 P3 做进程隔离再换。建议**先抽象接口、后换实现**，避免届时推倒重来。
3. **目录扫描热重载**：开发期监听目录变更自动 reload，还是仅重启生效？建议 P0 仅重启生效，P1 加文件监听（`fs.watch`）。
4. **db 对象 API 的查询表达能力**：`find({ where, sort })` 只做等值过滤，复杂查询（范围/或/聚合）需落回 `db.sql`。是否给对象 API 加 query builder（如 `where: { size: { gt: 1024 } }`）？建议 P0 先只做等值，复杂查询走 SQL。
5. **inline「分离」状态迁移范围**：内联画布转独立窗口时，画布状态（输入/滚动/选中）迁移到什么粒度；`setExpandHeight` 动态调高的 API 细节。建议 P2 细化。
6. **模板插件是否开放更多模式**：`none`/`list`/`doc` 之外，是否加 `form`（表单输入）、`grid`（网格）？建议 P2 先做三种基础模式，观察需求再扩。

---

## 13. 快速索引

| 想做什么 | 看哪里 |
|---|---|
| 查完整接口签名 | [plugin-api.md](plugin-api.md) |
| 理解架构分层/演进路线 | [plugin-platform.md](plugin-platform.md) |
| 查安全立场（用户负责） | [plugin-api.md](plugin-api.md) §6、[plugin-platform.md](plugin-platform.md) §6 |
| 查错误码 | [plugin-api.md](plugin-api.md) §1.3 |
| 查排序/推荐机制 | 本文 §3.2–3.5 |
| 查数据库能力 | [plugin-api.md](plugin-api.md) §5.1、本文 §7.1a |
| 查插件形态/分离 | 本文 §8、[plugin-platform.md](plugin-platform.md) §7.4 |
| 查模板插件 | 本文 §8.2、[plugin-api.md](plugin-api.md) §28.3 |
| 查形态/后台留存 | [plugin-platform.md](plugin-platform.md) §7.4、本文 §8 |
