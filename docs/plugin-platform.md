# QingQi插件平台规划（启动器内联画布 + 宿主 API 能力 + 动态插件）

> 状态：草案 v4 · 2026-12-07
> 范围：`nsh-app`（UI 层，nsh 0.8.1）与 `nsh-app/ext/qingqi-native`（原生能力层）；旧的 Rust 桌面实现已删除
> 配套：[plugin-api.md](plugin-api.md)（原子接口契约）、[plugin-guide.md](plugin-guide.md)（插件开发教程与运行原理）

---

## 附：当前实现状态（2026-12-08）

> 本文是**目标架构**。下表如实标注仓库当前落地程度，避免把「设计」误读成「已实现」。

| 设计项 | 状态 | 落点 |
|---|---|---|
| 单一宿主 API `qingqi.*` | ✅ | `nsh-app/src/sdk/`（契约 + 宿主 API 构造）、`nsh-app/src/core/`（宿主实现）、`nsh-app/ext/qingqi-native/`（Rust nshm） |
| `definePlugin` / manifest / features | ✅ | `packages/sdk/` 对外入口；各插件 `plugins/<id>/manifest.json` 是插件自带的元数据单一来源，`manifest.ts` 只做类型适配 |
| 插件目录 `plugins/<id>/` | ✅ | 11 个插件，各自带 `nsh.json`（id/version/apiVersion/engines） |
| 内置插件（剪贴板/设置/关于/托盘） | ✅ | `nsh-app/src/builtin/`，与动态插件同一套契约 |
| inline 内联画布 / 分离 window / 模板插件 | ✅ | `src/host/InlineCanvas.tsx`、`PluginWindow.tsx`、`TemplateView.tsx` |
| SQLite 剪贴板 / 插件 KV / frecency | ✅ | `src/core/clipboard.ts`、`db.ts`、`store.ts`、`catalog.ts` |
| 15 秒未确认自动回滚 | ✅ | `ext/qingqi-native/src/display.rs`（CoreGraphics FFI）+ `src/core/engines.ts` |
| helper 独立进程 | ⚠️ | 当前为**进程内引擎**（`src/core/engines.ts`），接口按 helper 契约冻结；未拆成独立二进制 |
| `.nshpkg` 整包签名 | ✅ | `nsh keygen` / `nsh certify` / `nsh publish` / `nsh verify` 实测可用；NSHP 格式，用于**整个 app 的自更新**（updater.packages），一个 app 只有一个 running package |
| `.nshpkg` 作为「插件包」运行期加载 | ❌ | 不适用。nsh 0.8.1 的 `.nshpkg` 是整包签名格式，不是插件分发格式；TSX 宿主无 `loadPackage` 入口。不能用它做「每个插件一个包、运行期注入」 |
| 放入目录即生效、不重编译宿主 | ✅ | `src/core/loader.ts` + `src/builtin/plugin-workbench.tsx`：把 `plugin.json` 放进 `<dataDir>/qingqi/plugins/<id>/`，在工作台点「重新加载」即注册进目录，**无需重编译** |
| Windows 平台等价 | ⚠️ | 未适配；macOS 走真实系统 API，其它平台如实降级报错 |

### 关于运行期加载的实测结论（重要）

对 nsh 0.8.1 做了逐项实测，结论如下 —— 这决定了插件包格式不能照搬原文的 `.nshpkg`：

1. **`.nshpkg` 是整包签名，不是插件包**。`nsh publish` 产出 NSHP 格式（`NSHP` magic + 签名清单 + bundle 字节码），
   `nsh verify` 校验，`updater.packages` 一次只运行一个包，用于 app 自更新。没有「一 app 多插件包」的概念。
2. **TSX 宿主禁止字符串代码执行**。正式构建里 `eval` / `new Function` 被禁用
   （`the Function constructor is disabled: nsh runs no code from strings`），所以运行期插件**不能携带 JS 源码**。
3. **字面量 `import()` 可用**，`nsh build --split` 会拆出独立 chunk 并按需加载（`import("./X")` 实测在点击时才执行）。
   但导入路径必须构建期已知，做不到「扫描目录里的任意新文件并 import」。

因此本仓库采用**双加载器**：

- **BuildTimeLoader**（`src/core/registry.ts`）：JSX 插件（需要 `nsh:rt`）随宿主构建，`--split` 下按需加载 chunk。
- **RuntimeLoader**（`src/core/loader.ts`）：template 插件用**纯 JSON DSL**（`plugin.json`）描述行为，`enter.op` 支持
  `text / template / timestamp / json / upper / lower / trim`，宿主用写死的解释器执行 —— 数据/代码分离，
  符合 nsh 安全模型。放入目录即生效，工作台提供**加载 / 测试 / 打包 / 安装**四件套。

插件工作台入口：启动器搜「插件工作台」。它真实可跑：安装一个 `plugin.json` → 立即出现在命令目录 → 可被搜索与执行。
宿主 API 契约（`definePlugin` / `qingqi.*`）对上述两种插件完全一致，未来若换成 Rust root host 加载真正的
`.nshpkg`，template 插件的 JSON 包可直接平移，JSX 插件只需改加载器。

---

## 0. 一句话结论

QingQi采用 **uTools 式「内联画布为中心」** 的插件范式，拆成四层：**基座（启动器内核 + 内联画布）**、**宿主 API 能力（宿主内建，随包编译）**、**helper 进程（官方预装，按需唤起）**、**动态插件（nshpkg，纯 TSX）**。

- 核心交互范式对齐 uTools：**插件默认内嵌在启动器画布**，用户输入 → 匹配功能入口（feature）→ 内联展示，想独立才「分离」成窗口。
- 安装包内置基座 + 剪贴板核心 + 轻量宿主 API 能力；**重引擎**（SSH 终端、HTTP 抓包、下载引擎、显示控制）以 **helper 进程**形式随包预装，但**不常驻内存**，插件首次使用时才按需唤起。
- 其余插件全部以 **`.nshpkg`** 打包、运行期加载，通过宿主 API 接口或 helper 通道开发。**插件不验签、接口不校验权限**，用户对所用插件负全责（见 §6）。
- **插件按「界面形态」分三种**：① `inline`（内联画布，**默认与一等公民**）；② `window`（独立窗口，「分离」后）；③ `background`（无 UI 后台）。另有正交的 `template` 模板插件（低门槛，只填数据不写 UI）。
- 目标是「内置 + 动态插件覆盖全部现有功能，macOS + Windows 双平台」，接口预留系统能力与 AI 能力的扩展位。

---

## 1. 目标与非目标

### 目标

| # | 目标 | 可验证结果 |
|---|---|---|
| G1 | 安装包只含基座 + 剪贴板核心 + 轻量宿主 API | 主 bundle 体积显著下降，启动到可搜索 < 300ms |
| G2 | 插件以 `.nshpkg` 独立构建、下发、启停、卸载 | 放入/删除包后重启即生效，无需改宿主代码 |
| G3 | 插件只依赖稳定契约 | 宿主重构内部模块，插件包无需重编译 |
| G4 | 能力可组合 | 截图 → 二维码 → 剪贴板 → 下载，全部由原子接口串起来 |
| G5 | 现有插件能力 100% 覆盖 | 每个插件功能点都有对应接口（见 §8 对照表） |
| G6 | 双平台一致 | macOS / Windows 语义一致，平台差异由基座内部消化 |
| G7 | 插件免校验、用户负责 | 接口不做权限校验、包不验签；插件管理器展示来源/版本供用户判断 |
| G8 | 重引擎不常驻 | 宿主启动时 helper 不加载；首次使用才 spawn，空闲回收 |
| G9 | 内联画布为中心 | 插件默认内嵌启动器画布，输入→匹配→内联展示，可「分离」成窗口 |
| G10 | 低门槛模板插件 | 非前端开发者用 `template` 形态（只填数据+回调）也能出插件 |

### 非目标（明确不做）

- 不做**功能重做**——以现有插件功能面为准，不新增业务。
- 不做**权限校验与签名验证**——插件接口不做权限拦截、`.nshpkg` 不验签，用户对所用插件负全责（见 §6）。
- 不做**进程级沙箱**（见 §6）。
- 不做插件间的**共享依赖注入**——每个 `.nshpkg` 单文件、自包含。
- P0–P2 不实现 **UI + helper 插件的完整形态**——仅预留接口与设计（见 §7.3），P3 落地。

---

## 2a. 实现分层：Rust 内核与可替换 UI（2026-12-09 落地）

产品形态是类 uTools 的快捷键启动器 + 插件平台。实现层的硬约束是：**Rust 提供全面稳定的接口，UI 层与插件层只做简单封装，因为后期可能整体换掉 UI 层**。因此业务实现与状态机必须留在 Rust，不能沉淀在 TS 侧。

| 层 | 位置 | 依赖 | 职责 |
|---|---|---|---|
| 能力内核 | `ext/qingqi-core` | **零** `nsh-*` / 零 UI 依赖；纯 Rust + `serde` | 12 个能力模块（`apps/capture/curl/db/display/host/http/image/json/net/plugins/qr`）、通用 `Outcome` DTO、`ProgressSink` 回调抽象、下载 / 抓包 / 索引状态机。可单独 `cargo test`，可被任何宿主层复用 |
| 绑定层 | `ext/qingqi-native` | `nsh-core` / `nsh-base` + `qingqi-core`（path） | **唯一**依赖 nsh 的 crate。只保留 `#[module]` 壳、`JsObject` DTO、`Outcome → XxxOutcome` 转换、`Callback → ProgressSink` 适配；不含任何业务策略 |
| SDK 契约 | `nsh-app/src/sdk` | 绑定层生成的类型 | `types.ts` 全量中文 JSDoc 契约、`host-api.ts` 的 snake_case→camelCase + `HostError` 包装 |
| UI 层 | `src/host`、`plugins/*/view.tsx` | 仅 `ctx.qingqi.*` | 只渲染信号，不含策略；换 UI 层时整层替换 |

硬约束：

- 内核里**不许出现** `JsObject`、`#[module]`、`Callback`、信号、窗口类型；跨边界只传 `serde` 结构体或 JSON 字符串。
- 进度回推用 `qingqi_core::http::ProgressSink` trait（绑定层实现 `CallbackSink` 适配 nsh 回调），内核不认识任何宿主回调类型。
- 公共结构体字段与方法签名即 SDK 契约，变更按 semver 评估；`src/sdk/types.ts` 的中文 JSDoc 与之对应。
- 换 UI 层时只需重写绑定层与 UI，`qingqi-core` 原样复用；`nsh.json` 仍按 path 指向 `qingqi-native`，nsh 生成的 `.nsh/rust` workspace 结构不变（两个 crate 各自带空 `[workspace]` 节，避免被上层 workspace 吸收）。

> 本轮只完成 **Rust 侧**分层。`src/core/*.ts`（约 3200 行）里的下载队列 / 计划任务、排序打分与 frecency、软件索引缓存、插件生命周期计时仍是 TS 侧业务逻辑，是下一批下沉对象；会话卸载已落地（`src/core/runtime.tsx`），独立 Dock 图标属基础目标必做项，当前仍待补齐。

---

## 2. 四层结构

```
┌─────────────────────────────────────────────────────────────┐
│  基座（随安装包，常驻）                                      │
│  ┌───────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │ 启动器内核     │  │ 内联画布      │  │ 插件管理器        │  │
│  │ (Launcher)    │  │ (Inline View)│  │ (Plugin Manager) │  │
│  │ 命令注册表/排序 │  │ 内嵌渲染区    │  │ 发现/启停/卸载    │  │
│  └──────┬────────┘  └──────┬───────┘  └────────┬─────────┘  │
│  ┌──────┴──────────────────┴──────────────────┴──────────┐  │
│  │  内置插件：剪贴板核心 / 设置 / 关于 / 托盘              │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────┬───────────────────────────────────┘
                           │ 调用
┌──────────────────────────▼───────────────────────────────────┐
│  宿主 API 能力层（qingqi-native，Rust nshm，随宿主编译）           │
│  host / fs / store / secrets / app / clipboard / media /      │
│  data / proc / net.request / window / notify / hotkey /       │
│  tray / settings / commands / events / i18n                   │
│  —— 单一宿主 API 对象：import { qingqi } from "@qingqi/sdk"        │
│  —— 另含 helper 调度：qingqi.helper（见 §7）                  │
└──────────────────────────┬───────────────────────────────────┘
                           │ 按需 spawn / RPC
┌──────────────────────────▼───────────────────────────────────┐
│  helper 进程（官方预装，随包分发，按需唤起）                  │
│  download-helper / proxy-helper / remote-helper / display-    │
│  helper —— 独立进程，崩溃隔离、不常驻、可独立升级              │
└──────────────────────────┬───────────────────────────────────┘
                           │ 被 import（specifier 解析）
┌──────────────────────────▼───────────────────────────────────┐
│  动态插件层（.nshpkg，纯 TSX）                                │
│  json / qr / image-compress / quick-launch / download /       │
│  api-debugger / http-capture / ssh / display / anti-peeping   │
│  只 import：qingqi（宿主 API + helper 通道）/ 内置 UI 原语     │
└──────────────────────────────────────────────────────────────┘
```

关键点：

- **单一大对象宿主 API**：插件 `import { qingqi } from "@qingqi/sdk"` 拿到一个对象，轻量能力通过 `qingqi.<namespace>.<verb>()` 访问，重引擎能力通过 `qingqi.helper` 通道访问（对插件仍是同一个宿主 API，实现路径内部路由）。
- **宿主 API 是「读时绑定」**：`@qingqi/sdk` 只是类型 + 运行时从 `globalThis.qingqi` 取宿主注入的单例，插件包不打包任何宿主代码。
- **插件包不带 native**：`.nshpkg` 内只有 source / bytecode / sourceMap / asset（nsh 包格式限制），所有系统能力来自宿主的宿主 API 能力或 helper 进程。

---

## 3. 关键技术前提（已核查）

| # | 结论 | 依据 | 影响 |
|---|---|---|---|
| F1 | nsh 0.8.1 支持 JS 动态导入，但 bundler 只重写**字面量** `import()` | `nsh-js/src/chunks.rs` 的 `__nsh_import` | 运行期加载需 `globalThis.__nsh_import("id", deps)`，见 §5.3 |
| F2 | **宿主 Rust 可以加载 `.nshpkg`** | `nsh_engine::load_package` / `verify_package` 返回 `LoadedPackage { bundle, assets, app }` | 「打包后下发插件」这条路是通的；签名验证为可选，本设计不验签 |
| F3 | 包内**不能带 Rust**，只有 source/bytecode/sourceMap/asset | `nsh-package` 包格式 | 系统能力必须预编译进宿主（宿主 API 能力）或独立 helper 进程——这就是做「宿主 API + helper」分层的原因 |
| F4 | `Storage` 上限 5 MB | nsh storage 实现 | 剪贴板历史必须用 SQLite + 图片落盘（P0 必做） |
| F5 | 包可声明 `capabilities`，运行期 `Access` 判定 | `Header.capabilities` → `policy.declared` | 本设计**不启用** capabilities 权限闸门（用户负责，见 §6） |
| F6 | helper 进程是**独立二进制**，不走 `.nshpkg` | 包格式限制（F3） | helper 随宿主导入 `helpers/` 目录，插件只通过 RPC 调用 |

---

## 4. 基座职责与内置范围

### 4.1 基座 = 启动器内核

基座实现「启动器」（Launcher）能力，是所有插件的入口与宿主：

| 模块 | 职责 |
|---|---|
| 命令注册表 | 合并内置命令 + 各插件 `features` 静态元数据，统一排序、上下文打分、前缀解析 |
| 启动器 UI | 输入框 + 结果列表 + 弹层，全局热键唤起，Esc 逐层回退 |
| **内联画布** | 启动器预留的内嵌渲染区，承载 `inline` 插件与 `template` 插件的展示（uTools BrowserView 的对应物） |
| **输入源识别** | 自动识别输入/剪贴板类型（json/base64/时间戳/文件/图片/窗口），驱动上下文打分与 feature 路由 |
| 插件管理器 | 发现、启用/禁用、版本、来源展示、卸载 |
| 设置中心 | 主题、快捷键、开机自启、插件管理、窗口保留时长等全局设置 |
| 托盘 | 单例系统资源，插件只能 `contribute`（见 §7） |
| 事件总线 | 跨插件的 `AppEvent` 发布/订阅 |
| **helper 调度器** | 按需 spawn / 回收 helper 进程，管理 RPC 通道（见 §7.2） |

### 4.2 内置（随包，非动态）

| 插件 | 归属理由 |
|---|---|
| **剪贴板核心** | 高频、需后台常驻监听、是启动器上下文打分的数据源；但**历史存储**走宿主 API 能力的 `clipboard.history` |
| **设置** | 基座自身 UI，管理全局配置与插件管理 |
| **关于** | 基座自身 UI |
| **托盘** | 单例系统资源，多插件注册会互相覆盖，归基座 |

### 4.3 转为动态插件（10 个）

`json-parser` / `qr-code` / `image-compress` / `quick-launch` / `download-manager` / `api-debugger` / `http-capture` / `ssh` / `display-optimizer` / `anti-peeping`。

---

## 5. 动态插件与 `.nshpkg` 分发

### 5.1 插件包 = `.nshpkg`

- 每个插件一个 `.nshpkg`，内含编译后的 chunk（默认导出 `definePlugin(...)`）+ manifest + 资源。
- **不验签**：宿主直接加载包内容，不校验签名、证书、来源。用户对所用插件负全责（见 §6）。

**构建与加载**：

```bash
nsh build          # 产出 com.qingqi.quick-launch.nshpkg
```

**宿主加载**（不验签，直接解包加载）：

```rust
let loaded = nsh_engine::load_package(&bytes, assets_root)?;
// loaded.bundle -> 交给运行时；loaded.assets -> asset:/ 根目录
// loaded.app -> id / name / version / build
```

### 5.2 目录布局

```
plugins/
└── com.qingqi.quick-launch.nshpkg   # 单文件包（或解包目录）

helpers/                              # 官方预装 helper（随宿主安装包）
├── qingqi-remote-helper              # SSH / SFTP / FTP 引擎
├── qingqi-proxy-helper               # 抓包代理 / CA 引擎
├── qingqi-download-helper            # 下载引擎
└── qingqi-display-helper             # 显示控制引擎
```

| 场景 | 路径 |
|---|---|
| 用户安装插件（macOS） | `~/Library/Application Support/qingqi/plugins/` |
| 用户安装插件（Windows） | `%APPDATA%\qingqi\plugins\` |
| 内置（随包，仅剪贴板核心） | `Contents/Resources/plugins/`（只读） |
| helper（随包预装） | `Contents/Resources/helpers/`（macOS）/ `%ProgramFiles%\qingqi\helpers\`（Windows） |
| 开发 | `QINGQI_PLUGIN_DIR` / `QINGQI_HELPER_DIR` 覆盖 |

### 5.3 加载器（BuildTime → Runtime 演进）

```ts
interface PluginLoader {
  load(id: string): Promise<PluginDefinition>;
  unload(id: string): void;
}
```

| 实现 | 机制 | 阶段 |
|---|---|---|
| `BuildTimeLoader` | 构建期 `import()` 字面量，插件与宿主同一次构建 | P0（先落地，验证整条链路） |
| `RuntimeLoader` | 运行期 `globalThis.__nsh_import("<id>", [])`，chunk 指向插件包 | P1（spike 验证后启用） |

**RuntimeLoader spike 清单（1–2 天，验证 F1/F2）**：

- [ ] 独立构建的 chunk 能否只依赖宿主 API（`qingqi`）而不带自身 bundle。
- [ ] `__nsh_import` 以运行时字符串调用是否可行。
- [ ] 多插件 chunk 的模块名是否冲突（必要时每包**单文件** chunk，禁用共享 split）。
- [ ] 卸载后模块表是否释放。

任一项失败 → 保持 `BuildTimeLoader`，运行期安装推迟到上游支持，不影响接口契约本身。

---

## 6. 安全立场（用户负责）

QingQi插件平台**不做权限校验，也不做签名验证**：

- 插件 JS 与宿主**同一上下文**，可以自由调用 `qingqi.*` 暴露的全部能力（文件、进程、网络、剪贴板、系统设置、helper 引擎），宿主**不拦截、不弹授权框、不返回 `E_DENIED`**。
- `.nshpkg` 插件包**不验签**——不校验签名、证书、来源，直接解包加载。
- **责任在使用插件的用户**：安装/启用某个插件，即表示用户信任该插件来源并接受其行为。

宿主仅提供**工程层面的隔离**（不是安全边界）：

| 隔离 | 说明 |
|---|---|
| 数据隔离 | `store`/`db`/`secrets` 按插件 id 隔离，插件间互不可见 |
| 命名隔离 | `db` 表名自动加 `plugin_<id>_` 前缀，防跨插件表冲突 |
| 单例资源 | 托盘/全局热键等单例资源归基座，插件只能 `contribute`，避免互相覆盖 |

> **明确不做**：进程级沙箱、权限声明与校验、代码签名与公证、第三方/官方插件区分。若将来要构建更严格的信任体系，属于独立演进方向，不在当前设计内。

---

## 7. 插件形态与 helper 通道

### 7.1 三种界面形态（内联为中心）

> 本节对齐 uTools 的「搜索框内联为中心」范式：插件**默认内嵌在启动器画布**，只有需要独立窗口时才「分离」。这是本版设计相对前版的**范式反转**——`inline` 从「次要形态」提升为一等公民，`window` 降为「分离后的例外」。

| 形态 | 说明 | 定位 |
|---|---|---|
| `inline` | 启动器内联画布，默认形态 | **一等公民**，绝大多数「单面板即用」工具 |
| `window` | 独立窗口（用户从内联画布「分离」），统一外壳 | 需要长时、多面板、多开的工具 |
| `background` | 无 UI 后台插件 | 剪贴板监听、托盘网速等常驻任务 |

**关键交互模型（对齐 uTools）**：

```
用户唤起启动器（全局热键）
  │
  ├─ 输入 / 拖入文件 / 截图 / 剪贴板自动粘贴
  │     └─ 输入源自动识别（json / base64 / 时间戳 / 文件 / 图片 / 窗口）
  │
  ├─ 匹配 features（多插件、多 feature 竞争打分）
  │     └─ 命中后，插件渲染进【内联画布】（不另开窗）
  │
  └─ 用户可「分离」→ 内联画布转独立窗口（window 形态）
```

**feature 是一等公民**（对齐 uTools 的 `features`）：一个插件不再等于「一个窗口」，而是等于「一组 feature」，每个 feature 有独立的触发指令（`cmds`）与职责。例：一个「编码工具」插件可提供 `md5` / `时间戳` / `base64` 三个 feature，各自独立被搜到、各自在内联画布里呈现。

> 与 uTools 的对应：`features` ↔ 本设计的 `contributes.features`（原 `contributes.commands` 升级）；内联画布 ↔ BrowserView；「分离」↔ uTools 的分离功能；`template` 形态 ↔ uTools 的 `window.exports` 模板插件。

### 7.1a 模板插件（`template` 形态，低门槛）

> 对齐 uTools 的 `window.exports` 模板插件机制，目标是让**非前端开发者也能出插件**：不写 JSX，只声明模式 + 填数据 + 给回调，宿主负责渲染。

| 模式 | 说明 | 典型场景 |
|---|---|---|
| `none` | 无 UI，进入即执行一段代码（如隐藏窗口 + 执行动作） | 一键动作 |
| `list` | 列表模式：提供数据源，宿主渲染列表 + 详情 | 查词、转换结果列表、文件列表 |
| `doc` | 文档/富文本展示 | 帮助、说明、渲染 markdown |

`template` 插件的 `manifest` 不写 `main`，改用 `template` 字段声明模式与回调；宿主内联画布按模式渲染。完整接口与示例见 [plugin-api.md](plugin-api.md) §28.3 与 [plugin-guide.md](plugin-guide.md) §8.2。

> 注意：`template` 是「界面形态」之上的**开发范式**，与 `inline`/`window` 正交——`template` 默认渲染进内联画布（等价 uTools 的模板就是内联在搜索框里）。

### 7.1b 形态与留存策略总表

| 形态 | 默认渲染位置 | 留存策略 |
|---|---|---|
| `inline` | 启动器内联画布 | 跟随启动器，不独立计时 |
| `template` | 启动器内联画布（宿主按模式渲染） | 跟随启动器 |
| `window` | 独立窗口（分离后） | 空闲回收（默认 5 分钟，可配） |
| `background` | 无 UI | 常驻 |

> `inline`/`template`/`window` 的完整生命周期、多开/单例、后台留存策略，统一在 §7.4「插件运行时模型」中设计。

### 7.2 两类插件实现方式（核心新增）

QingQi插件按「能力来源」分为两类，二者在 `definePlugin` 层面对开发者透明，差异只在 manifest 声明与底层实现路径：

| 类型 | 能力来源 | manifest 声明 | 阶段 |
|---|---|---|---|
| **纯 JSX 插件** | 只调 `qingqi.*` 宿主 API 能力（轻量能力 + helper 通道） | `type: "jsx"`（默认，可省略） | P0 起 |
| **UI + helper 插件** | JSX 界面 + 自带/复用 helper 进程（重引擎） | `type: "ui-helper"` + `helper` 字段 | P3 预留接口，P0–P2 不落地 |

> 说明：P0–P2 阶段，SSH/抓包/下载/显示这些**重引擎能力**已经由「官方预装 helper」提供（见 §7.3），插件调 `qingqi.helper` 通道即可，**不需要自己写 helper**。所以 P0–P2 的插件在代码上都是「纯 JSX」，只是底层能力由 helper 进程承载。「UI + helper 插件」指的是将来**第三方插件自带独立 helper** 的扩展形态，本次仅预留设计与接口。

### 7.3 helper 进程（折中方案）

#### 设计目标

重引擎（SSH 协议栈、TLS 代理、下载引擎、显示控制）**不常驻宿主进程**，而是编译成独立二进制随宿主预装，插件首次使用时按需唤起：

- **崩溃隔离**：helper 崩溃不影响宿主与其它插件。
- **不常驻内存**：宿主启动时不加载，插件不用即不占资源。
- **可独立升级**：helper 与宿主解耦，可单独发版。
- **插件仍纯 TSX**：引擎是官方预装的，插件不打包 native。

#### 调度模型

```
插件调用 qingqi.engines.helper.spawn("remote", { ... })
        │
        ▼
宿主 helper 调度器：
  ├─ 检查 remote-helper 是否已运行
  ├─ 未运行 → spawn 独立进程（heredoc 凭据通过 stdin/env 传递，不经命令行）
  ├─ 建立本地 RPC 通道（Unix socket / 命名管道）
  └─ 返回 HelperHandle
        │
        ▼
插件通过 handle.rpc(method, params) 调用引擎能力
  事件（终端输出、传输进度、抓包记录）通过 handle.onEvent 推送
```

#### 生命周期与回收

| 时机 | 动作 |
|---|---|
| 插件首次调用 `qingqi.engines.helper.spawn` | 启动 helper 进程，建立 RPC |
| 插件 `deactivate` / 关闭窗口 | 引用计数 -1 |
| 引用计数归零 + 空闲超时（如 60s） | 优雅关闭 helper，回收进程 |
| 宿主退出 | 强杀所有 helper |

#### helper 清单

| helper | 承载命名空间 | 对应插件 |
|---|---|---|
| `qingqi-remote-helper` | `remote`（SSH/SFTP/FTP） | SSH |
| `qingqi-proxy-helper` | `proxy` + `capture`（代理/CA/抓包） | HTTP 抓包 |
| `qingqi-download-helper` | `download`（下载引擎） | 下载管理器 |
| `qingqi-display-helper` | `display`（显示控制） | 显示优化 |

#### 与方案 A（全下沉宿主）的平滑演进

宿主 API 接口签名**不区分实现路径**——`qingqi.engines.remote.connect()` 的签名在「进程内调用」和「跨进程 RPC」下保持一致。因此：

- P0 可先用**进程内**实现快速跑通（等同于方案 A），接口冻结；
- 后续把 `remote`/`download`/`proxy`/`capture`/`display` 的实现切换到 helper 进程，**插件代码零改动**；
- helper 化是**实现层演进**，不是接口变更。

---

### 7.4 插件运行时模型（session / 形态生命周期 / 后台留存）

> 这一节统一回答三个问题：**插件实例状态怎么管理**（session）、**窗口/内联形态怎么开合**（生命周期）、**后台状态留存多久**（回收策略）。三者是同一套「运行时状态模型」的三个面，必须一起设计，否则会得到互相打架的机制。

#### 7.4.1 状态分层：进程级 vs 插件级 vs 会话级

```
宿主进程生命周期（跨插件，宿主退出即失）
  └─ 插件实例状态（active 期间的订阅/句柄/后台任务）
       ├─ 窗口实例（window 形态：独立窗口的 open/close/focus）
       ├─ 内联画布实例（inline 形态：挂载/卸载）
       └─ 业务会话（SSH 连接、下载任务、抓包记录——活的连接）
```

每一层都有独立的生命周期，但**归口到统一的状态机**管理。

#### 7.4.2 session 快照与恢复（工作区恢复）

插件可声明「可恢复」，宿主在合适的时机对插件状态做快照，崩溃或重启后恢复。

**插件侧钩子（`definePlugin` 新增）**：

```ts
export default definePlugin({
  id: "com.example.hello",
  // ...
  async snapshot(ctx): Promise<PluginSnapshot> {
    // 返回可序列化的状态快照（窗口位置、打开的会话、本地状态）
    return {
      windows: [/* { id, width, height, x, y, pluginState } */],
      sessions: [/* { sessionId, kind, meta } */],
      custom: { /* 插件自定义状态 */ },
    };
  },
  async restore(ctx, snap: PluginSnapshot): Promise<void> {
    // 宿主重启后恢复：重建窗口、重连会话、还原状态
  },
});
```

**宿主侧职责**：

| 时机 | 动作 |
|---|---|
| 插件正常退出 / 宿主即将退出 | 调 `snapshot()`，落盘到宿主数据目录 |
| 宿主崩溃（未及 snapshot） | 用最近一次已落盘快照恢复 |
| 宿主启动 | 对声明「可恢复」的插件调 `restore(ctx, snap)` |
| 恢复失败（如 SSH 需密码） | 降级：窗口恢复、会话标记「待重连」，不阻塞启动 |

**恢复策略分级**：

| 级别 | 恢复内容 | 默认 |
|---|---|---|
| `full` | 窗口 + 会话 + 自定义状态全恢复 | 有重引擎的插件 |
| `windows` | 只恢复窗口与布局 | 轻量工具 |
| `none` | 不恢复（每次冷启动） | 一次性工具 |

> 声明为 `manifest.restore: "full" | "windows" | "none"`（默认 `windows`）。`none` 的插件不参与快照，降低开销。

#### 7.4.3 窗口形态生命周期（`window`）

| 事件 | 宿主动作 | 插件钩子 |
|---|---|---|
| 命令触发 `open` | 创建窗口（或复用已存在单例），挂载 `render()` | `onWindowOpen?` |
| 窗口获得/失去焦点 | 广播 `window:focus` / `window:blur` | `onWindowFocus?` / `onWindowBlur?` |
| 窗口关闭 | 释放窗口视图实例，**模块保留**（可快速重开） | `onWindowClose?` |
| 窗口全部关闭 | 按留存策略回收（见 7.4.5） | `deactivate()` 若触发回收 |

**多开 vs 单例**（`manifest.window.multiple`）：

| `multiple` | 行为 | 适用 |
|---|---|---|
| `false`（默认） | 单例：重复 `open` 聚焦已有窗口 | 大多数工具 |
| `true` | 多开：每次 `open` 新建窗口 | 多会话工具（如 SSH 多连接） |

**浮层级别**（`manifest.window.level`）：

| `level` | 行为 | 适用 |
|---|---|---|
| `normal`（默认） | 普通窗口层级，不浮在全屏 App 之上 | 绝大多数窗口插件 |
| `floating` | 浮在普通窗口之上 | 需常驻可见的小工具 |
| `aboveDock` | 最高层级，覆盖全屏 App | 仅启动器、剪贴板这类全局入口 |

只有显式声明 `level` 的插件才会浮在其他 App（含全屏）之上；未声明的一律 `normal`，与系统普通窗口一致。

#### 7.4.4 内联形态生命周期（`inline`，一等公民）

`inline` 是**默认形态**，插件渲染进启动器预留的内联画布，与启动器**共享窗口生命周期**：

| 事件 | 说明 |
|---|---|
| 启动器打开 | inline 插件可被选中渲染进内联画布 |
| 输入变化 | inline 插件可响应启动器输入（如 JSON 实时格式化预览、二维码实时生成） |
| 用户「分离」 | 内联画布转独立窗口（升级为 `window` 形态），状态迁移、不丢失 |
| 启动器关闭/失焦 | inline 画布卸载，插件按留存策略回退 |
| 命令执行 | inline 插件可直接在画布内完成操作，无需开窗 |

**布局约束**：inline 画布由启动器分配高度（如 320px 弹层，可 `setExpandHeight` 动态调整，对齐 uTools），插件 `render(ctx)` 返回的 TSX 必须适配受限高度，不自绘外壳。适合 JSON 解析、二维码生成预览、单位换算、编码转换等「单面板即用」工具。

**「分离」机制（inline → window）**：用户可将内联画布「分离」为独立窗口。分离时宿主调用插件 `onWindowOpen` 钩子，画布状态（输入、滚动、选中）迁移到窗口。窗口关闭后回到 inline 模式（若启动器仍开着）或 `registered` 态。

> 与 `window` 的关键差异：inline **不独立开窗**，但其会话仍会计时空闲（见 7.4.5）。inline 是默认，`window` 是「分离」后的形态。

#### 7.4.5 后台留存策略（分层）

| 形态 | 留存策略 | 默认 |
|---|---|---|
| `background` | **常驻**：`activation: startup` 即激活，除非内存压力或用户禁用，否则不回收 | 常驻 |
| `window` | **空闲卸载**：最后一个窗口关闭后开始计时，满 5 分钟才 `deactivate` + 真正卸载；期间重新打开会撤销计时（`manifest.window.idleTimeoutSecs` / 全局设置可覆盖，`0` = 立即，`-1` = 不回收） | 5 分钟 |
| `inline` | **空闲卸载**：打开后无输入持续 5 分钟即卸载；关闭画布立即卸载 | 5 分钟（可配置 `manifest.window.idleTimeoutSecs`，`-1` = 不回收） |
| `template` | 跟随内联会话，共用上面的空闲规则 | 同上 |
| `background` | **常驻**：与窗口 / 内联生命周期解耦，宿主退出时统一 stop | 常驻 |

**卸载的语义**（区别于「删除插件」）：

- 卸载 = 释放这次会话的视图实例、WebView、宿主 API 缓存、持久界面状态、定时器与标题状态；插件的安装文件与目录项保留，下次搜索即重新加载。
- `deactivate` 只回调插件的清理钩子；这里两者都会执行，不再只调 `deactivate` 就把状态留在内存里。
- nsh 的 JS 模块本身不能按 id 从运行时里 GC，所以「卸载」指会话实例卸载；编译进 bundle 的静态定义仍在，但不再持有任何会话资源。
- 后台插件的采集服务不受窗口 / 内联卸载影响，只有宿主退出或被禁用时才 stop。

**全局设置**：设置中心提供「窗口插件空闲留存时长」开关（关 = 立即回收；默认 5 分钟；可设 -1 常驻）。`background` 插件不受此影响。

---

## 8. 插件能力 → 接口对照表

> 完整接口签名见 [plugin-api.md](plugin-api.md)。此表回答「现有功能点能否用接口实现」，并标注能力来源（宿主 API 内建 vs helper）。

| 插件 | 关键能力 | 所需命名空间 | 能力来源 |
|---|---|---|---|
| 剪贴板核心 | 监听/捕获文本/图片/文件、历史查询、置顶、删除、写回系统剪贴板、忽略规则 | `clipboard` `store` `hotkey` | 宿主 API 内建 |
| JSON 解析 | 格式化/压缩/校验/树浏览、JSONPath/字段提取 | `data.json` | 宿主 API 内建 |
| 二维码 | 生成矩阵/保存 PNG、扫码识别、历史 | `media.qr` `store` | 宿主 API 内建 |
| 图片压缩 | 导入/压缩/批量队列、质量模式、输出 | `media.image` `fs` | 宿主 API 内建 |
| 快速启动 | 动作 CRUD、`${param}` 提取/替换、脚本执行（shell/node/python）、路径/URL 打开 | `proc` `app` `commands` `store` | 宿主 API 内建 |
| 下载管理器 | 任务 CRUD、断点续传、多段、限速、定时、分类、HAR/URL 导入导出 | `download` `fs` `store` | helper（下载引擎） |
| API 调试器 | 集合/环境/变量 CRUD、单次 HTTP 请求、前置/后置脚本、断言、cURL/Postman/OpenAPI 导入、代码生成 | `net.request` `data.json` `store` `secrets` | 宿主 API 内建 |
| HTTP 抓包 | 代理启停、CA 证书、会话捕获/HAR、重写、Mock、限速、断点、视频嗅探、Composer | `proxy` `capture` `net.request` | helper（代理引擎） |
| SSH | 会话（终端/SFTP）、文件传输、远程文件读写 | `remote` | helper（SSH 引擎） |
| 显示优化 | 显示模式快照/切换/还原 | `display` | helper（显示控制） |
| 防窥屏 | 遮罩层/窗口隐藏 | `window` | 宿主 API 内建 |
| 设置/关于/托盘 | 主题、快捷键、开机自启、托盘项 | `settings` `hotkey` `app` `tray`（内置，但接口仍开放） | 宿主 API 内建 |

---

## 9. 演进路线

### P0 · 基座与契约（2–3 周）

- [ ] 抽出 `qingqi-native` 宿主 API 骨架，先落地 P0 子集：`host` / `fs` / `store` / `db` / `app` / `clipboard` / `data` / `proc` / `net.request` / `window` / `notify` / `hotkey` / `settings` / `commands` / `helper`（通道骨架）。
- [ ] 剪贴板使用 SQLite + 图片落盘（解决 F4 的 5 MB 上限），并完成旧 Storage 数据的一次性导入。
- [ ] 启动器内核：命令注册表、排序、上下文打分、**输入源自动识别**、**内联画布**、执行。
- [ ] `@qingqi/sdk`：`definePlugin`、`qingqi` 宿主 API、类型定义、UI 原语。
- [ ] 插件管理器 UI。
- [ ] `BuildTimeLoader` + JSON 插件作为第一个包（打通链路，JSON 插件作为首个 `inline` 形态样板）。

**验收**：删掉 JSON 插件包后启动器不再显示该命令；放回即恢复；`nsh check && nsh test` 全绿。

### P1 · 运行期加载 + 全插件落地（2–3 周）

- [ ] RuntimeLoader spike（§5.3 清单），产出结论与最小实现。
- [ ] `.nshpkg` 安装/卸载/更新（原子替换，不验签）。
- [ ] 落地全部 10 个动态插件：二维码、防窥屏、图片压缩、快速启动、下载、API 调试、抓包、SSH、显示优化。
- [ ] 补齐 P1 命名空间：`media` / `download` / `proxy` / `capture` / `remote` / `display` / `secrets` / `i18n` / `events`。
- [ ] **helper 通道落地**：`remote` / `download` / `proxy` / `capture` / `display` 五个命名空间实现为 helper 进程（先进程内、后跨进程，接口签名不变）。
- [ ] 插件错误隔离：加载失败/崩溃不影响宿主，管理器可重试。
- [ ] Windows 平台适配与联调。

**验收**：不重新构建宿主，放入 `.nshpkg` 即出现新插件；不兼容包被拒且给出原因；helper 按需 spawn、空闲回收；macOS / Windows 双平台功能等价。

### P2 · 扩展能力 + 模板插件 + 运行时模型（3 周）

- [ ] **`template` 模板插件**：`none` / `list` / `doc` 模式落地（宿主渲染，开发者只填数据+回调）。
- [ ] **inline「分离」机制完善**：内联画布转独立窗口的状态迁移、多开。
- [ ] **session 快照与恢复**：`snapshot` / `restore` 钩子 + 工作区恢复（见 §7.4.2）。
- [x] **后台留存策略**：窗口空闲回收（默认 5 分钟，可配置）+ 后台常驻（见 §7.4.5）。
- [x] `background` 插件：`manifest.background` + `startBackground`/`stopBackground`，启动时幂等拉起、退出清理（剪贴板为样板）。
- [ ] 更多系统能力：电源、外设、屏幕、音频等，按需追加。
- [ ] 插件更新通道与版本回滚。

### P3 · 生态（4 周+）

- [ ] **UI + helper 插件完整形态**：第三方插件自带 helper 二进制，开放 `helper` 字段与 RPC 契约（§7.2 预留的设计此时落地）。
- [ ] 受限脚本执行（API 前后置脚本，运行在受限上下文）。
- [ ] 插件市场/registry 分发渠道。

---

## 10. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 运行期 chunk 加载不可用（F1/F2 验证失败） | 无法「装完即用」 | 保留 `BuildTimeLoader`；插件目录作为构建输入；向上游提 chunk loader 需求 |
| 多插件 chunk 模块名冲突 | 串包、白屏 | 每包**单文件** chunk；禁止包间共享 split |
| QuickJS 单上下文，插件互相影响 | 一个插件卡死启动器 | 重活一律走 helper/异步线程池；`activate` 超时；插件内禁止同步长循环 |
| helper 进程泄漏（僵尸进程） | 资源占用 | 引用计数 + 空闲超时回收；宿主退出强杀；崩溃自动重启策略 |
| helper RPC 通道异常（helper 崩溃/断连） | 功能不可用 | 宿主检测断连 → 标记会话失效 → 插件可重试 `spawn`；错误码 `E_ENGINE_GONE` |
| Storage 5 MB | 历史丢失 | P0 即迁 SQLite（已列入） |
| 插件数据库滥用（db 直写宿主表/跨库） | 数据污染、互相干扰 | db 受控 SQL 隔离：表名前缀隔离、禁 ATTACH/跨库、参数绑定强制 |
| session 快照过大/过频 | 拖慢退出、占磁盘 | 快照限体积 + 节流；`restore: "none"` 插件不参与；可配置快照频率 |
| 恢复失败（SSH 需密码、资源已失效） | 启动卡顿、半恢复状态 | 降级恢复：窗口先恢复、会话标记「待重连」；超时熔断 |
| 接口过早固化 | 后期难改 | 只增不改 + `apiVersion` 主版本；宿主 API 命名空间化，加能力 = 加命名空间 |
| 包化后 UI 漂移 | 与设计稿不一致 | SDK 提供 `Chrome/Form/List` 等原语，插件不自绘外壳 |
| 插件来源不可信却可自由调用系统能力 | 潜在恶意行为 | 不设门槛，责任归用户：管理器展示来源/版本，用户在安装前自行判断（§6） |
| 托盘/热键被多插件抢占 | 冲突 | 单例资源归基座，插件只能 `contribute` |
| Windows 平台差异（路径/注册表/证书） | 功能不等价 | 平台差异收敛在宿主 API 能力层与 helper，插件无感 |

---

## 11. 待定决策

1. **分发渠道**：自建 registry、GitHub Releases，还是先只做「本地导入 `.nshpkg`」？建议先本地导入，P3 再上渠道。
2. **inline「分离」机制细节**：内联画布转独立窗口时，画布状态（输入/滚动/选中）的迁移范围、`setExpandHeight` 动态调整高度 API 的具体字段，待 P2 细化；已确定「inline 为默认、window 为分离后形态」。
3. **UI 原语开放程度**：只开 `Chrome/Form/List` 最小集，还是全量 `src/ui/*`？建议最小集。
4. **AI 能力接入方式**：直接走云服务（免密钥 LLM），还是抽象 `ai` 宿主 API 由用户配 provider？建议后者，接口先行、实现后置。
5. **helper RPC 协议**：采用 JSON-RPC 2.0 还是自定义消息帧？建议 JSON-RPC 2.0（生态成熟、易调试），流式事件用独立通知通道。
6. **UI + helper 插件第三方 helper 的定位方式**：P3 开放后，插件自带 helper 二进制如何被宿主定位与加载？建议 P3 先仅官方 helper，第三方 helper 再议。
7. **db 对象 API 查询表达能力**：`find({ where, sort })` 只做等值过滤；复杂查询落回 `db.sql`。是否加 query builder（范围/或/聚合）？建议 P0 先只做等值。
8. **session 快照频率**：固定「退出时」快照，还是周期快照（如每 5 分钟）+ 退出快照？建议先「退出时 + 关键状态变更时」快照，P2 再评估周期快照。
