# GPUI 版本对照核对表

本文逐项核对归档的 GPUI 实现（`archive/gpui/`）与当前 nsh 实现（`nsh-app/`），覆盖功能点、快捷键、UI 设计稿（27 张）三个维度。作为「一比一还原」工作的验收清单。

## 1. 版本与文案（设计稿 18）

| 项 | GPUI / 设计稿 | 当前实现 | 状态 |
|---|---|---|---|
| 版本号 | 0.9.2 | 0.9.2（nsh.json ×2 + version.ts） | ✅ |
| 构建标识 | 4f2a91c | 4f2a91c | ✅ |
| 构建日期 | 2026-11-04 | 2026-11-04 | ✅ |
| 名称 | 轻启 | 轻启 | ✅ |
| 技术栈文案 | Rust + GPUI 0.2.2 · macOS Metal (blade) / SQLite (rusqlite) · serde | 同左 | ✅ |
| 架构概览 | 命令系统 / 插件系统 19 crate·13 内置 / 平台抽象 / 主题系统 35+ 色 | 同左 | ✅ |
| 页脚动作 | 开源许可 · 反馈问题 · 查看文档 · 复制版本信息 | 同左 | ✅ |

## 2. 快捷键模型（设计稿 16）

GPUI 的核心理念：「键盘是一等公民，鼠标是备选」，所有插件共用一套按键法。

### 2.1 全局按键（跨所有插件一致）

| 按键 | 设计稿语义 | 当前实现 | 状态 |
|---|---|---|---|
| `Option+Space` | 呼出 / 收起启动器 | GlobalShortcut 注册 launcherKey=alt+space | ✅ |
| `Alt+V` | 剪贴板历史 | GlobalShortcut 注册 clipboardKey=alt+v | ✅ |
| `↑` / `↓` | 选择 / 预览同步 | Launcher.move(±1) + onMouseEnter 跟随 | ✅ |
| `Enter` | 就地展开内联 | activate(item, false) | ✅ |
| `Option+Enter` | 直接打开独立窗口 | activate(item, alt=true) | ✅ |
| `Cmd+K` | 窗口内命令面板（全部动作） | commandPalette 切换，搜索空串显示全部 | ✅ |
| `/` | 聚焦当前列表搜索框 | inputRef.focus()（http URL 除外） | ✅ |
| `Cmd+,` | 打开当前插件自己的设置 | 打开 com.qingqi.settings | ✅ |
| `Cmd+R` | 刷新当前数据（重扫 / 重查） | 清空查询 + 重建目录 + 强制重扫应用索引 + 提示 | ✅ |
| `Esc` | 只做一件事：退一层 | 内联→关闭画布；有输入→清空；否则关窗 | ✅ |
| `Cmd+Q` | 退出应用 | nsh 宿主 quitMode=explicit + saveSnapshots | ✅ |

### 2.2 插件态快捷键

| 按键 | 设计稿语义 | 当前实现 | 状态 |
|---|---|---|---|
| `Esc`（防窥屏） | 解除遮罩 | 已实现 | ✅ |
| `⌘C`（二维码识别态） | 复制内容 | view 有 copy() 但无按键绑定 | ⚠️ |
| `⌘O`（二维码识别态） | 打开链接 | 有动作但无按键绑定 | ⚠️ |
| `⌘S`（二维码识别态） | 另存图片 | 有动作但无按键绑定 | ⚠️ |
| `⌘V`（二维码识别态） | 粘贴截图识别 | 设计稿有，当前靠「选择图片」 | ⚠️ |
| `⇧⌘C`（执行错误态） | 复制错误详情 | 设计稿 19 要求，当前无错误态通道 | ❌ |
| `⌘O`（执行错误态） | 打开日志目录 | 同上 | ❌ |
| `Cmd+Shift+R`（快速启动） | 快速运行 | 状态栏提示有，需确认绑定 | ⚠️ |

图例：✅ 已对齐 · ⚠️ 功能在但快捷键未绑定/降级 · ❌ 缺失。

## 3. 插件功能点（15 个 GPUI 插件）

| 插件 | 核心功能（GPUI） | 当前实现 | 状态 |
|---|---|---|---|
| about 关于 | 版本/技术栈/架构 | 内置 com.qingqi.about | ✅ |
| anti-peeping 防窥屏 | 全屏遮盖、Esc 退出、自定义图片 | 有；自定义图片降级 | ⚠️ |
| api-debugger | 集合树/环境/请求编辑/响应/OpenAPI/Postman/cURL 导入 | 核心齐；导入能力部分 | ⚠️ |
| clipboard 剪贴板 | 搜索/置顶/分类/回写/设置 | 内置；设置面板已按 08b 重做 | ✅ |
| display-optimizer | 显示器枚举/HiDPI 切换/15s 确认回滚 | 有；真机需 macOS 权限 | ✅ |
| download-manager | 多任务/断点续传/并发/限速/导入导出/定时 | 核心齐；定时/导出历史缺 | ⚠️ |
| gpui-demo | GPUI 组件实验场 | 无对应（技术栈不同，非目标） | — |
| http-capture | 代理/HTTPS 隧道/过滤/断点/Mock/重写/文本工具/HAR | 核心代理+过滤；断点/Mock/文本工具部分 | ⚠️ |
| image-compress | PNG/JPEG/WebP 批量/质量/保留 alpha/目录导出 | 齐 | ✅ |
| json-parser | 格式化/压缩/校验/JSONPath/双栏 | 齐 | ✅ |
| qr-code | 生成/识别/纠错/尺寸/边距/历史 | 核心齐；历史/快捷键缺 | ⚠️ |
| quick-launch | 动作仓库/参数/环境变量/运行历史/停止 | 齐 | ✅ |
| ssh 远程管理 | SSH/SFTP/FTP 多会话/终端/文件传输 | 核心齐；FTP/FTPS 降级 | ⚠️ |
| system-settings | 主题/快捷键/插件/索引/目录/权限/诊断 | 通用页已按 14 三合一 | ✅ |
| tray 托盘管理 | 网速显示/展示模式/明细/高级 | 有；字段较设计稿略简 | ⚠️ |

## 4. UI 设计稿（27 张）

| 设计稿 | 当前实现 | 状态 |
|---|---|---|
| 01 设计系统 | theme.json token 对齐（青瓷 #3E7C74 / 暖纸 #F8F6F2 等） | ✅ |
| 02 图标 | Icon 组件语义化 | ✅ |
| 03 启动器搜索 | 820×604、68 输入区、60 行高、36 状态栏、系统真模糊 | ✅（背景按用户决定保持真模糊） |
| 04 启动器内联 | InlineCanvas 内联 + ⌘↵ 分离 | ✅ |
| 05 API 调试器 | 集合树 + 请求编辑 + 响应区 | ✅ |
| 06 HTTP 抓包 | 代理开关 + 过滤 + 请求列表 + 详情 | ✅ |
| 07 远程管理 | 连接列表 + 终端 + SFTP | ✅ |
| 08 剪贴板 | 左列表 + 右预览双栏 | ✅ |
| 08b 剪贴板设置 | 采集开关 + 长度上限 + 过滤规则 + 快捷键 | ✅（本次重做） |
| 09 下载管理器 | 批量输入 + 四态筛选 + 进度 + 汇总 | ✅ |
| 09b 下载设置 | 并发/限速/分片/代理 | ⚠️ 部分 |
| 10 快速启动 | 动作列表 + 参数表单 + 运行历史 + stdout | ✅ |
| 11 图片压缩 | 批量列表 + 格式/质量 + 节省统计 | ✅ |
| 12 二维码 | 生成/识别双栏 + 参数 | ✅ |
| 14 系统设置（上） | 通用页三合一（启动/主题/快捷键） | ✅（本次对齐） |
| 14b 系统设置（下） | 插件管理/索引/目录/检测/诊断 | ✅ |
| 15 轻量插件卡片 | 各插件内联形态 | ✅ |
| 16 键盘模型 | 见 §2 | ✅（插件态部分 ⚠️） |
| 17 外接屏优化 | 显示器列表 + 模式 + 15s 回滚 | ✅ |
| 18 关于 | 见 §1 | ✅（本次对齐） |
| 19 启动器三态 | 空/无结果已实现；执行错误态缺 | ⚠️ |
| 20 托盘设置 | 三组设置 | ⚠️ 字段略简 |
| 21 SSH 新建连接 | 表单 + 认证方式 + 测试连接 | ✅ |
| 22 cURL 导入 | 解析预览 + 导入 | ⚠️ 部分 |
| 23 二维码识别 | 识别结果 + 复制/打开/另存 | ⚠️ 快捷键缺 |
| 24 抓包树 | 按域名聚合树 | ⚠️ 当前为平铺列表 |
| 25 确认对话框 | 危险操作统一结构 | ✅ |
| 26 通用三态 | 空/加载/错误 | ✅ |
| 27 深色模式 | 三界面深色对照 | ✅（theme.json dark token） |

## 5. 本次已完成的改动

1. **版本与文案**：nsh.json（根目录 + nsh-app）、version.ts、About 页全部对齐设计稿 18。
2. **启动器快捷键**：补 `Cmd+K` 命令面板、`/` 聚焦、`Cmd+,` 插件设置、`Cmd+R` 刷新，修正 `Esc` 逐层回退与状态栏提示。
3. **系统设置通用页**：按设计稿 14 把「启动与关闭 / 主题与外观 / 快捷键」合并为单一滚动页。
4. **剪贴板设置面板**：按 08b 重做——采集内容三开关、长度上限 4k/20k/100k、过滤规则、打开快捷键、清空历史；并让 watcher 真正遵守采集类型/长度/过滤规则。
5. **插件窗口标题栏**：移除「独立窗口」副标题与「归并到启动器 / 关闭」文字，右侧只留插件自己的状态，对齐设计稿 05/09 等。
6. **测试**：修复 HTTP 抓包端口竞争（残留进程），41/41 通过。

## 5b. 第二轮 bug 修复（用户实测反馈）

| 报告的问题 | 根因 | 修复 | 状态 |
|---|---|---|---|
| 快捷键（Esc / ⌘K 等）不生效 | 全部绑在 `Input.onKeyDown`，焦点一离开输入框就失效；且 keymap 默认 `when:notEditing`，输入框 autoFocus 时裸 Esc 永不触发 | 改用 nsh 应用级 `keymap.bind`，`scope:"app"` + `when:"always"`；处理统一走 `runAction`；移除 Input 的重复兜底避免连退两层 | ✅ |
| 进入插件后 Esc 没反应 / Esc 关不掉启动器 | 同上；且独立窗口 `closeOnEscape:false` | 全局 Esc 按焦点分发：内联→收起画布，插件窗口→关闭窗口，启动器→清空搜索词/关窗；独立窗口开 `closeOnEscape:true` 兜底 | ✅ |
| 托盘栏目不对 | `TraySettings` 只有「网速/明细」两组，字段与设计稿 20 不符 | 按设计稿 20 重写为「网速/明细/高级」三组，补齐「样式 / 展示各活跃网络接口速率 / 展示累计接收和发送量 / 最大网卡数 / 刷新间隔 / 弹窗宽度」 | ✅ |
| 托盘图标不对 | `Tray.set()` 从未传 `icon` | 传设计稿 `tray.svg` 的 data URI（macOS 模板图标），支持「图标+文字 / 仅图标 / 仅文字」 | ✅ |
| 托盘网速没显示 | `Tray.set()` 从未传 `title` | 定时 `Net.sample()`，按「展示模式」拼成 `title` 文本实时显示；采样与 UI 更新分离避免定时器反复重建 | ✅ |
| 启动器没真的毛玻璃 | 只在 Window 设 `backdrop="window"`（部分 macOS 版本不真正模糊） | 根视图加 `macos={{ backdrop:{material:"underWindowBackground", blending:"behindWindow", state:"active"} }}`，对齐 gpui 版 vibrancy.rs 的 `NSVisualEffectView`；保留系统真模糊，不画假渐变 | ✅ |
| 独立窗口没展示 Dock 图标 | 插件窗口未声明 `taskbar` | 显式 `taskbar:true`（GPUI 版用 dock agent 给每个窗口独立图标，TSX 层做不到，窗口归入主 app 的 Dock 图标） | ✅（降级） |

新增 `Bugfix.test.tsx` 5 条回归测试覆盖上述快捷键/托盘行为。全量 **46/46 通过**。

## 5c. 后台服务与软件索引（用户反馈「改 nsh 后后台服务/索引丢了」）

| 项 | GPUI 实现 | 本次 nsh 实现 | 状态 |
|---|---|---|---|
| 插件后台服务 | `manifest.background: true` + `PluginManager::start_background`，启动时拉起，与窗口无关（剪贴板 `ClipboardService::start_background`） | SDK 新增 `background` 与 `startBackground`/`stopBackground`；`core/runtime.tsx` 的 `syncBackgroundServices` 幂等拉起 / 禁用清理 / 退出停止；`backgroundServices()` 可观察 | ✅ |
| 剪贴板常驻采集 | 插件 manifest `background: true` | 内置剪贴板插件改为 `startBackground → startClipboardWatcher`，窗口没打开也采集；移除 App.tsx 硬编码启动与视图里的重复 effect | ✅ |
| 软件索引 | `AppIndexService` 扫 `/Applications` 等目录，读 Info.plist、别名/拼音、图标缓存 SQLite，使用频率排序 | `qingqi-native` 新增 `Apps` 模块：深度 4 递归扫描、Info.plist 元数据、本地化名、别名/拼音、iconutil 导出 64px 图标；后台线程两阶段扫描 + TS 轮询，缓存 JSON；`core/app-index.ts` 搜索/频率排序/启动 | ✅ |
| 启动器展示 | `app_catalog.search("")` 把应用混进默认结果，与插件共用一个打分轴 | 默认页显示常用应用（按使用频率），查询时应用与插件统一按分数排序；应用行显示真实图标 + 路径 + 「应用」徽章；⌘R 强制重扫 | ✅ |
| 性能 | Rust 后台线程 | 实测同步扫描会让 macOS 启动器卡数秒（截图测试连续失败）；改后台线程 + 300ms 轮询后 15/15 视觉用例全绿 | ✅ |

新增 `Services.test.tsx` 5 条回归测试（后台幂等/回退/索引别名拼音/真实应用搜索/剪贴板无窗口采集），视觉用例新增 `/tmp/qingqi-03c-launcher-apps.png`。全量 66 条中 65 条通过；唯一失败是「外接屏优化」在无外接显示器的 headless 环境下读不到 CoreGraphics 模式表（与本轮改动无关，A/B 关掉索引扫描后仍失败）。

> 上表是这一轮「先补回来」的版本；随后按用户要求把扫描策略与排序逻辑逐条对齐 GPUI，见 5d（图标由 sips 改为 iconutil、缓存升到 v2、排序收敛为唯一函数），当前全量 **83/83 ✓**。

## 5d. 扫描与排序逻辑逐条对齐 GPUI（用户要求「逻辑应该一致，只是换了个 UI 层」）

原则：**nsh 版不再自造扫描/排序策略，Rust 侧平移 GPUI 实现，TS 侧只做薄封装与渲染。**

### 5d.1 应用索引（`qingqi-app::app_index` / `app_index_store` / `qingqi-platform::apps`）

| GPUI | nsh | 对齐点 |
|---|---|---|
| `SCAN_DIRS` | `apps.rs::SCAN_DIRS` | `/Applications`、`/System/Applications`、`/System/Library/CoreServices/Applications` 三处同源 |
| `APP_SCAN_MAX_DEPTH = 4` | 同 | 递归深度一致，套娃目录（如 Utilities）能扫到；`*.app/Contents` 里嵌的 helper 应用跳过 |
| 探查 → 比对 → 复用缓存 | `refresh_index()` | 先只列 `.app` 路径比对上一轮快照；路径集合未变**直接返回缓存**，不读 plist、不转图标 |
| 变了才全量 | `scan_application_metadata()` | 读 `Info.plist`（名称/版本/bundle id/最小系统） |
| `AppIndexStore`（SQLite 全文 + `search_page`） | 缓存 JSON `app-index-v2.json` + TS 侧 `queryTerms` 全词 `includes` | 语义等价：`LIKE` 预过滤 → 原词与归一化词都命中才算 |
| 中文名（`InfoPlist.strings` / `InfoPlist.loctable`） | `apps/localized.rs` | 先 `.lproj/InfoPlist.strings`（UTF-16 BOM / UTF-8 / OpenStep 三种格式自解析，不 fork `plutil`），再 `InfoPlist.loctable`，最后英文名 |
| 别名 / 驼峰拆分 / 拼音首字母 | `app_aliases()` / `camel_case_split()` / `normalize()` | `VSCode` → `vs code`、剔除显示名自身、归一化变体一并入索引 |
| `search_text`（`\n` 分隔全字段） | `search_text()` + `AppEntry.search` | 名称 / 路径 / bundle id / 别名 / 拼音拼成一条小写检索串 |
| 图标 iconutil → 最大 PNG → 裁透明边 | `apps/icons.rs` | `ICON_SIZE_PX = 64`、`ICON_CACHE_VERSION = 2`、`TRIM_ALPHA_THRESHOLD = 8`；破损（缺失 / 0 字节 / 解码失败）即删重导 |
| 两阶段发布（先元数据后图标） | `publish_scan(.., false)` → `icons::populate` → `publish_scan(.., true)` | 搜索页不必等 117 个应用转图标，先可用再变完整 |
| 后台线程 + 轮询 | `thread::spawn` + `pollScan()`（TS 300ms） | 主线程绝不同步扫（同步会让 macOS 启动器卡数秒） |
| 探查节流 30s / `force_rescan` | `PROBE_INTERVAL_MS = 30_000` / ⌘R 传 `force` | 同上 |

### 5d.2 排序（`qingqi-core::plugin::sort_commands` + `Command::score`）

唯一排序函数：`total = keyword + (intent + clipboard_boost) × 0.25 + effective_frecency × 1.5`，
同分按 `kind`（`plugin 0 → action 1 → app 2`）再按标题。`catalog.ts` 的 `sortCommands` 与 GPUI 逐行一致，
应用与插件**共用这一条轴**（不再各算一套分再硬拼）。

| 分项 | GPUI | nsh |
|---|---|---|
| 标题精确 / 前缀 / 包含 | 120 / 105 / 90 | 同 |
| 关键字精确 / 包含 | 100 / 70 | 同 |
| 副标题包含 | 45 | 同 |
| 显式前缀 | 独占 130；前缀 + 正文 = 正文分 + 80 | 同（`app safari` → 200，单 `app` → 70） |
| `score_with_context` | 前缀命中再 +240，意图 `matcher 权重 × 100` | 同（`"app "` 上下文 → 120 + 240） |
| 意图识别 | text / json / url / file / image / timestamp / base64 | `detectKinds` 同集合 |
| 使用度 | `frecency`（SQLite 记录，时间衰减）+ `USAGE_WEIGHT 1.5` | 同一张表 `q_com_qingqi_host_frecency`，`recordUse` 写入 |
| 默认页 | `build_default_results` + `polish_default_results`（剪贴板置顶、其余加「常用 · 」前缀） | `defaultResults()` 全零分后统一排序；剪贴板置顶 + `FREQUENT_PREFIX` |

### 5d.3 验证

- `nsh check` ✓；`nsh build` ✓（419.5 KB js / 1.4 MB bytecode）
- Rust 单测 23 ✓（别名展开、驼峰拆分、归一化、`search_text`、缓存往返、嵌套 helper 跳过、`.strings` 编码）
- `nsh test` **83/83 ✓**（新增 `Catalog.test.tsx` 5 条覆盖打分梯度/前缀/上下文/排序/意图识别）
- `nsh test Visual.test.tsx --target macos` **17/17 ✓**，应用行图标走 `file://` + 绝对路径渲染真实彩色图标
  （`asset:` 只映射随包资源，运行期生成的图标会 404 —— 已实测确认）

## 6. 剩余项（按优先级）

> 2026-05 复核：下面 ①②③ 已补齐并在真机（`nsh test Visual.test.tsx --target macos`）截图核对；④ 的主要项也已落地，见每条的「状态」。

1. ✅ **执行错误态**（设计稿 19）：`src/core/failures.ts` 提供执行失败通道（写 `logs/errors.log` + 信号），`runtime` / `PluginWindow` 的 `invoke` 与渲染都接住异常；启动器展示错误条、头部「执行失败」、状态栏 ⇧⌘C 复制详情 / ⌘O 打开日志 / ↵ 重试。回归：`Migration.test.tsx`、截图 `/tmp/qingqi-19-error.png`。
2. ✅ **二维码识别态快捷键**（设计稿 23）：`plugins/qr-code/view.tsx` 的 `onKey` 早已绑定 ⌘C/⌘O/⌘S/⌘V 与 ⇧⌘C，本条此前属文档过时，代码无需改动。
3. ✅ **抓包树**（设计稿 24）：`plugins/http-capture/view.tsx` 提供「树状 / 列表」切换、域名组头（折叠符 + 域名 + 计数）与底部 `N 个域名 · M 条请求`。截图 `/tmp/qingqi-24-capture-tree.png`。
4. ◑ **次要能力**（逐项状态）：
   - ✅ cURL 导入：`ext/qingqi-native/src/curl.rs`（`Curl.parse`）+ API 调试器弹层，支持 `-X/-H/-d/--data-binary/-F/-u/-b`、续行符、`{{变量}}` 收集。截图 `/tmp/qingqi-22-curl-import.png`。
   - ✅ 定时下载 / 优先级 / 代理 / 全局请求头 / 断点续传 / 限速：`Http.download_start` 的 `opts`（`DownloadOptions`）+ `core/engines.ts` 的计划任务与并发队列。截图 `/tmp/qingqi-09b-download-settings.png`。
   - ✅ 抓包规则层（设计稿 06c）：`capture.rs` 的 `Rule`（`breakpoint` / `mock` / `rewrite` / `block`）+ 弱网延迟 + 挂起队列与人工处置；视图侧规则面板六个页签（断点 / 重写 / Map Local / 拦截 / 弱网 / 重放）。截图 `/tmp/qingqi-06c-rules.png`。
   - ❌ FTP / FTPS：仅有 SFTP 与本地文件，FTP 协议未实现（Rust 侧无对应模块）。
   - ❌ 文本工具（JSON/时间戳之外的对比、正则调试等）：未迁移，当前只有 JSON 解析与时间戳换算两个插件。
5. ❌ **每个插件窗口的独立 Dock 图标（基础目标必做项，不是可选项）**：GPUI 用 dock agent 子进程 + `hide_dock_icon`（Accessory）实现；nsh/TSX 层无对应 API，当前 `taskbar:true` 只能归入主 app 图标。要做独立图标需 Rust root host + dock agent 子进程，可平移 `archive/gpui/qingqi-app/src/app/dock_agent.rs` 与 `qingqi-platform/src/macos.rs`。此前记为「受 nsh 限制不做」属误判，已更正。

### 6.1 Rust 侧仍欠的深水区

- SSH / SFTP：当前走系统 `ssh`/`sftp` 命令，未换成 `russh`（换成内嵌协议栈后才有端口转发、keepalive 细粒度控制）。
- 下载分段并发（多连接 Range 并行）未做，只有单连接续传。
- HTTPS 抓包仍是 CONNECT 隧道 + 记录主机，未做证书 MITM，因此看不到 HTTPS 明文。

> 说明：GPUI 版本中的 `gpui-demo`（组件实验场）依赖 Rust GPUI 技术栈，与当前 nsh 架构不同，不属于功能对齐目标。
