## 基础目标（用户 2026-12-09 重述，最高优先级，架构决策以此为准）
- 产品定位：**类 uTools 工具**——快捷键唤出启动器，插件化平台。
- 分层硬要求：**Rust 提供接口**，UI 层与插件层使用；Rust 接口要尽可能全面、稳定，可参考其他项目 SDK（uTools `utools.*` / Raycast / Tauri plugin / VS Code `vscode.*`）。**UI 层只做简单封装，因为后期可能换掉整个 UI 层** → 业务逻辑/状态机必须留在 Rust，不许沉淀在 TS `src/core/*`。
- 插件生命周期：支持**后台服务插件**（常驻）；**无后台服务的插件在内存里驻留 5 分钟，5 分钟后卸载**（注意是「卸载」，不是只 `deactivate`）。
- 窗口形态：**独立窗口 + 内联窗口**都要有；**独立窗口必须有独立 Dock 图标**（此前写成「受 nsh 限制不做」是错的，属必做项；GPUI 归档 `archive/gpui/qingqi-app/src/app/dock_agent.rs` + `qingqi-platform/src/macos.rs` 可作为平移参考）。
- 对照现状的已知差距（2026-12-09 核查）：① Rust 只有 `qingqi-native` 一个 crate，12 个模块全用 nsh `#[module]` 注册 → 接口被 UI 框架绑死，应拆出无 nsh 依赖的 `qingqi-core`；② `src/core/*.ts` 3192 行含下载队列/计划任务、排序打分、frecency、软件索引等纯业务逻辑，换 UI 层会连带重写；③ `taskbar: true` 只是让窗口归入主 app 的 Dock 图标，不是独立图标；④ `windowIdleSecs: 300` + `manifest.idleTimeoutSecs: 300` 已存在，但只在「最后一个窗口关闭」时触发，到期只调 `def.deactivate()`，`loader.unloadPlugin()` 未接上，内联会话也未纳入计时。

## 工程约定（青柒 / qingqi）
- 产品代码只在 `nsh-app/`：界面 TSX，重活走 `ext/qingqi-native`（Rust nshm）或系统 API。
- 插件一律 `definePlugin({...})`，放 `nsh-app/plugins/<id>/{index,view}.tsx`；内置插件放 `src/builtin/`。
- 插件拿宿主能力只经 `createHostApi("<pluginId>")`（`qingqi.*`，源码 `src/sdk/host-api.ts`），不要直接 import core 内部状态。
- 术语统一：一律用「宿主 API / Host API」，禁止再用「门面 / Facade」（含代码标识符、注释、文档）。
- SDK 结构（`src/sdk/types.ts` 为唯一契约）：命名空间分三层——基础能力 / 宿主集成 / 高级引擎 `engines.*`（内置插件专用）。所有失败抛 `HostError` + `isHostError()` 识别；不返回魔法字符串或 error 字段。所有公开类型/方法/字段必须带**中文 JSDoc**（接口/类/函数/方法全注释，含 `@param`/`@returns`/`@throws`/`@example`；IDE hover 依赖），契约文档 `docs/plugin-api.md` 同步。新增 API 走 `createHostApi(id)`，不直接 import core 内部。
- **能力实现归 Rust**：`qingqi.*` 的业务能力由 `ext/qingqi-native/src/host.rs` 的 `Host` 模块提供（info/reveal/open/removeTree/stat/list/run/which/base64*/timestampParse），TS SDK 只做薄封装 + HostError 包装，禁止在 TS 层拼凑或留占位。新增能力先加 Rust 模块方法再接 TS。
- **不留占位**：不实现的能力不要进契约（如 AI 命名空间已删除，GPUI 里也没有）。`PluginInput` 必须显式 interface（Omit 丢 JSDoc）；index.ts 显式逐项导出类型（不用 `export type *`，IDE 跟随不稳定）。
- `nsh.json` 的 capabilities 必须显式：`process.execute` 列全命令、`fs.read/write` 列出根、windows 对象要写 kinds/levels 且 overlay 单列。
- 验证命令：`cd nsh-app && nsh check && nsh test`；视觉核对 `nsh test Visual.test.tsx --target macos`（截图在 /tmp/qingqi-*.png）。
- GPUI 旧实现只在 `archive/gpui/`，不作为代码来源，但作为**功能/快捷键/UI 对照基准**；逐项核对表在 `docs/gpui-parity.md`。
- 设计稿 27 张在 `docs/design/reference/`，UI 以「一比一还原」为目标。启动器背景按用户决定用**系统真模糊**（`frame=default` + `backdrop=window`），不画固定淡绿渐变。
- 版本统一 0.9.2（根目录 + nsh-app 两个 nsh.json + core/version.ts）；About 页技术栈文案按设计稿写 GPUI（展示用），真实栈是 TSX+nsh。
- 全局键盘模型（设计稿 16）集中在 `src/host/Launcher.tsx`：↑↓/↵/⌥↵/⌘K/`/`/⌘,/⌘R/Esc 逐层退。
- 常驻后台服务：`manifest.background:true`（或 `form:"background"`）+ `startBackground/stopBackground`，由 `core/runtime.tsx` 的 `syncBackgroundServices` 幂等管理；停止时须保存启动时那份 def，不能靠 `definitionOf()`（运行期插件可能已卸载）。
- 重活禁止在主线程同步跑：Rust 模块开 `thread::spawn` + `pollScan()` 由 TS 轮询（软件索引 `Apps` 模块即此模式）。同步扫描会让 macOS 真机启动器卡数秒、后续视觉用例全挂。
- 软件索引：`ext/qingqi-native/src/apps.rs` + `apps/{icons,localized}.rs`（平移 GPUI `app_index` / `qingqi-platform::apps`）→ `core/app-index.ts` → Launcher；缓存 `<data>/qingqi/cache/app-index-v2.json`，应用使用频率复用 catalog 的 `app:<path>` id。
- **扫描/排序逻辑必须与 GPUI 一致，UI 层才允许不同**：探查（只列路径比对，未变直接复用缓存）→ 变更才全量元数据 → 先发布元数据 → 再导出图标 → 落盘；排序只有一个函数 `keyword + (intent+clipboard_boost)×0.25 + frecency×1.5`，同分 `plugin 0 → action 1 → app 2`，应用与插件共用（`core/catalog.ts::sortCommands` ↔ `PluginManager::sort_commands`）。对照表在 `docs/gpui-parity.md` §5d，打分回归在 `Catalog.test.tsx`。
- nsh 的 `Image` 读本地绝对路径用 `file://<path>` 或裸路径；`asset:/...` 只映射**随包资源**（走 dev host 的 `/assets/...`，运行期生成的文件会 404）。

## 插件分发（web 包）要害
- 宿主只内置 `src/builtin/`（剪贴板/设置/关于/托盘/工作台）+ `HOST_PLUGINS`；`gen-registry.py --release` 让后者为空，官方插件全部走 `.nshplug`。
- web 插件跑在**同源 about:blank iframe**：`window.nsh` 只在**父窗口**，桥必须沿 `self→parent→top` 找通道，并把 `__qingqiSettle` 挂到父窗口。
- WebView 内容既不进 `app.texts()` 也不进 `app.screenshot()`；验证只能看宿主侧副作用（clipboard / fs / store）。夹具 `python3 scripts/build-probe.py` + `nsh test Bridge.test.tsx --target macos`。
- 包内布局必须对齐 `entry`（`web/index.html`）：打包脚本压平 + Rust `hoist()` 兜底，缺入口拒装。
- 插件视图不要 import 宿主内部（`src/core/*`、`qingqi-native`、`process`、`fs/promises`）——一律 `ctx.qingqi.*`，否则 `nsh package --target web` 解析失败。
