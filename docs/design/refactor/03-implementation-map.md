# 03 · 实现映射（Phase 3 · 面向 TSX + nsh 技术栈）

> 状态：Phase 3 交付物 · 配套可视化稿 `03-ui-design.html`
> 上游契约：`01-visual-system.md`（视觉/token）、`02-feature-audit.md`（功能/差异/§8 交接）
> 基准代码：`nsh-app/App.tsx`、`nsh-app/src/{host,builtin,core,ui,pages,sdk}/`、`nsh-app/plugins/<id>/view.tsx`、`nsh-app/ext/qingqi-native/`
> 原则：**内容层一份稿，宿主层两套壳，token 是接缝**。本文只做落地映射，不改 Phase 1/2 契约、不写产品代码。

---

## 0. 30 秒摘要

| 项 | 结论 |
|---|---|
| 界面总数 | 设计稿 28 张（27 既有 + 3 新增中的 30，另有 28/29/30 三张新稿；27 既有中 19 张 1:1 复用、8 张调整） |
| 代码落点 | 启动器/host 在 `src/host/`，内置工具在 `src/builtin/`，动态插件在 `plugins/<id>/view.tsx`，共享外壳在 `src/ui/` |
| 平台分支 | `nsh` 导出 `platform: PlatformInfo`（`platform.os` / `platform.name` / `platform.version`），是 `[data-platform]` 的运行时来源；**不是** DOM 的 `data-*` |
| 键位截获 | `Alt+Space` 全局走 `GlobalShortcut.register`（`App.tsx` 已有），`Alt+Enter` 应用内走 `keymap.bind(..., {scope:"app",when:"always"})`；二者可行性不同，见 §4 |
| 材质边界 | `Window.backdrop`（`window`/`sidebar`/`popover`/`hud`）+ `macos={{backdrop:{material,blending,state}}}` 已由 nsh 抽象；**DWM 三个属性 nsh 未暴露**，需 ext 或放弃，见 §2.3 |
| 做不到/降级 | 9 项，逐条见 §5（含每窗口独立 Dock 图标、Win 托盘常驻文字通道、DWM 着色、Win10 Mica） |

---

## 1. 设计稿界面 → 代码落点表

图例：**微调**=现有组件改样式/文案即可（多数是双平台键位与 gutter）；**新增组件**=需建 view 或弹层；**补能力**=逻辑/通道缺失，UI 已有稿。

### 1.1 启动器族与 host

| 稿 | 界面 | 代码落点 | 类别 | 动作要点 |
|---|---|---|---|---|
| 03 | 启动器搜索 | `src/host/Launcher.tsx`（list 284 / row 295 / sel-bar 304 / input 245） | 微调 | 状态栏两套键位文案；列表 `scrollbar-gutter: stable`（win 12）；度量 820×604/68/60/36 已吻合 02 §1.3 |
| 04 | 内联画布 | `src/host/InlineCanvas.tsx` + `plugins/json-parser/view.tsx` | 微调 | `⌥↵`→`Alt+Enter`、`⌘↵`→`Ctrl+Enter` 文案；1000×600 展开态 |
| 19 | 启动器三态 | `Launcher.tsx`（`notice` signal 71 / 行 273-275）+ `src/ui/States.tsx` | **补能力** | ①错误回传通道（code/message/retryable）②就地展开错误行 danger 8%+左 2px ③`⇧⌘C`/`⌘O` 绑定；无结果副文案统一（A3） |
| 30 | 命令面板【新】 | `Launcher.tsx`（`palette` action 191 + `dispatchAppAction`） | 微调 | 复用 03 行模板；placeholder 改「全部命令」、类型标统一「命令」；Esc 关面板保留输入 |

### 1.2 动态插件（`nsh-app/plugins/<id>/view.tsx`）

| 稿 | 界面 | 代码落点 | 类别 | 动作要点 |
|---|---|---|---|---|
| 05 | API 调试器 | `plugins/api-debugger/view.tsx` | 微调 | 标题右 140 占位；集合树 232→220；`tabular-nums`（142ms/2.4KB）；cURL 导入弹层→22 |
| 06 | HTTP 抓包 | `plugins/http-capture/view.tsx` | 微调 | Control Bar 按钮 win 进「⋯」溢出（只收纳不删除）；列表 gutter 12 |
| 24 | 抓包树 | `plugins/http-capture/view.tsx` + `ext/qingqi-native/src/capture.rs`（`CaptureEntry`） | **补能力** | 平铺→按域名聚合 + 树形/列表切换；原生层已返回 host/path/status，聚合在 TSX 侧做 |
| 07 | 远程管理 | `plugins/ssh/view.tsx` | 微调 | SFTP 332→320；`⌘O`→`Ctrl+O`；终端区保持等宽 |
| 21 | SSH 新建连接 | `plugins/ssh/view.tsx`（连接抽屉） | 微调 | 460 宽；私钥路径选择走原生对话框 |
| 08 | 剪贴板 | `src/builtin/clipboard.tsx` + `src/core/clipboard.ts` | 微调 | 7 类筛选文案一致；双栏 gutter |
| 08b | 剪贴板设置 | `src/builtin/clipboard.tsx`（设置层） | 微调 | `⌥V`/`Alt+V` 两套文案；上限/过滤/清空字段保留 |
| 09 | 下载管理 | `plugins/download-manager/view.tsx` | 微调 | 四态筛选；进度/速度 tabular-nums；gutter 12 |
| 09b | 下载设置 | `plugins/download-manager/view.tsx`（设置层） | **补能力+新增组件** | A1：设置条→独立层；补优先级/计划任务/全局请求头/导入导出（P04-7~9 软件缺） |
| 10 | 快速启动 | `plugins/quick-launch/view.tsx` | 微调 | `⌘⇧R`→`Ctrl+Shift+R` |
| 11 | 图片压缩 | `plugins/image-compress/view.tsx` + `ext/.../image.rs` | 微调 | 原生 `Image.compress` 已支持格式/质量/alpha/尺寸；仅外框与文案 |
| 12 | 二维码生成 | `plugins/qr-code/view.tsx` + `ext/.../qr.rs` | 微调 | `Qr.generate/png` 已支持纠错/尺寸/边距 |
| 23 | 二维码识别 | `plugins/qr-code/view.tsx` + `ext/.../qr.rs` | **补能力** | `Qr.decode` 已有；补 `⌘C/⌘O/⌘S/⌘V`（win Ctrl+*）四动作绑定（P08-5） |
| 14/14b | 系统设置 | `src/pages/SystemSettings.tsx` + `src/builtin/system-settings.tsx` | 微调 | 键位页两套文案；导航 232→220；**14b 插件管理分区加「打开插件工作台」入口→28** |
| 17 | 外接屏优化 | `plugins/display-optimizer/view.tsx` + `ext/.../display.rs` | 微调 | 15s 回滚横幅保留；HiDPI install/uninstall 为 macOS 专属，Win 降级注记 |
| 18 | 关于 | `src/pages/About.tsx` + `src/builtin/about.tsx` | 微调 | 420 宽；版本号 0.9.2 / 构建 4f2a91c |

### 1.3 内置工具 / 系统层

| 稿 | 界面 | 代码落点 | 类别 | 动作要点 |
|---|---|---|---|---|
| 28 | 插件工作台【新】 | `src/builtin/plugin-workbench.tsx`（已有，W01–W08 逻辑齐）+ `src/core/loader.ts` | **新增组件（UI 精修）** | 逻辑已实现（加载/测试/打包/安装/卸载/扫描结果/确认）；需按稿精修左右分栏 42/58、徽标、danger 错误卡、卸载复用 25。挂 14b |
| 29 | Win 托盘 pill【新】 | `App.tsx`（`Tray.set` 143-163，`traySpeed`/`trayRateText`）+ 新增 `src/host/TrayPill.tsx` | **新增组件+补能力** | 通知区图标已有；pill 需新 popup 窗口（`kind:"popup"`/`level:"floating"`）；Win 无 title 文字通道，见 §5 |
| 20 | 托盘设置 | `src/pages/TraySettings.tsx` + `App.tsx` 托盘 effect | 微调 | 「样式」组加 Win-only 说明行（11px）；网速采样 `Net.sample` 已有 |
| 22 | cURL 导入 | `plugins/api-debugger/view.tsx`（导入弹层） | 微调 | 520 宽；mono 12（win Cascadia）；解析反馈语义沿用 |
| 15 | 轻量卡 | `src/builtin/{about,tray}.tsx`、`plugins/{anti-peeping,display-optimizer}/view.tsx` | 微调 | 186 高小卡共用；插件工作台不进卡 |
| 25 | 确认对话框 | `src/ui/States.tsx` → `ConfirmDialog` | 微调（同稿） | 取消左确认右、焦点在取消、不翻转；danger 按钮 Enter 不触发 |
| 26 | 通用三态 | `src/ui/States.tsx` → `EmptyView`/`ErrorView`/`SkeletonRows` | 微调（同稿） | danger/success/warning 语义沿用；错误态 danger 8% + 左 2px |
| 27 | 深色模式 | `nsh-app/theme.json` + `src/ui/theme.ts` | 微调（同稿） | Dark token 已全量；Win 需 `DWMWA_USE_IMMERSIVE_DARK_MODE=1`（§2.3） |
| 01/02/16 | 设计系统/图标/键盘模型 | `src/ui/{Icon,Controls,theme}.tsx`、`theme.json` | 微调 | 16 枚图标 currentColor；16 键盘模型加 Windows 键位列 |

> 覆盖校验：02 §2 的 133 项功能点，均有上表落点或 §5 的明确降级说明；8 个界面元素缺口（§3.2 N1-a~N5）由 28/29/30 + 19 错误行 + 03 应用行承接。

---

## 2. 双平台 token 在 nsh 的落地方式

### 2.1 `[data-platform]` 的等价物：`platform` API（不是 DOM）

设计稿用根元素 `data-platform` 切 CSS 变量；**nsh 无 DOM、无 `data-*` 属性**。运行时来源是 `nsh` 导出的 `platform: PlatformInfo`：

```ts
import { platform } from "nsh";
// platform.os: "macos" | "windows" | "linux" | …
// platform.name: OS 名；platform.version: "10.0.22631" 等（可判 Win10/11）
// platform.idiom: "desktop" …
```

语义映射（**内容层仍用 theme.json 的 CSS 变量，宿主层用 `platform` 分支**）：

| 设计稿 `[data-platform]` | nsh 落地 | 位置 |
|---|---|---|
| `--qingqi-font-ui` / `--font-mono` | 两套 font-family 常量 + `platform.os` 选择；或 nsh `TextStyle`/class 按平台给不同 `fontFamily` | `src/ui/theme.ts`、`theme.json` 增 `macos`/`windows` 变体 |
| `--weight-emphasis` 500/600 | `platform.os` 分支返回数字，避免 CJK 500 合成 | `src/ui/theme.ts` |
| `--caption-lead/trail` 78/16、140 | `src/ui/Chrome.tsx` 的 `TitleBar` 按平台给 `paddingLeft/paddingRight` | `Chrome.tsx` |
| `--scrollbar-gutter` 0/12 | `Scrollbar.setTheme({...})` + 列表 viewport `scrollbar` prop；win 用 `mode:"always"` 近似常驻 | `src/ui/Controls.tsx`、`App.tsx` |
| `--r-outer` 16/8/0 | `<Window>` 的系统外框（mac 原生圆角；win 由系统 DWM），内容卡片仍用 theme radius | `App.tsx` / `runtime.tsx` `openPluginWindow` |
| 两套键位文案 | `keymap.label("alt+space")` 自动出 `⌥Space`/`Alt+Space`；固定文案（如「Enter」）在常量表里按平台取 | `src/ui/Controls.tsx`、`src/core/prefs.ts` |
| `--on-accent` / `--on-tint` / `--focus` | theme.json 增 token（Light/Dark 双档），组件引用 `bg-primary-foreground` 等 | `theme.json` |

> **主题**（`[data-theme]`）的等价物已经接通：`App.tsx:109 setColorScheme(current.themeMode)`，`theme.json` 有 light/dark 双档。新增 token（on-accent/on-tint/focus/hc-*）按 DTCG `modes` 同步补 `tokens.css`、`tokens.json`、`theme.json`。

### 2.2 材质：nsh 已支持的边界

| 层 | 设计稿 | nsh 落点 | 状态 |
|---|---|---|---|
| 启动器浮层（03/04/19/30） | mac `NSVisualEffectView(underWindowBackground/behindWindow)`；win Acrylic | `App.tsx:214 macos={{backdrop:{material:"underWindowBackground",blending:"behindWindow",state:"active"}}}` + `<Window backdrop="window" transparent>` | ✅ mac 已实现；`Backdrop` 类型注释明确 win11 映射 Mica/Acrylic，但**Acrylic 的 TintColor=accent_tint 无法从 TSX 指定**，见 §5 |
| 主插件窗 | Win Mica / Win10 solid | `<Window backdrop="window">`（`runtime.tsx` 开窗处） | ⚠️ `Backdrop` 抽象按平台映射，Win10 自动无 Mica；无法细调 Mica (host_BACKDROP_TYPE 的 Mica Alt) |
| 视图级保底模糊 | 半透明底色让明暗主题可读 | `App.tsx:210 bg-background/55` | ✅ |
| 面板 | 恒实底 | 各 view 用 `bg-card`/`bg-background`，禁止再叠 backdrop | ✅ 纪律项 |
| HC / 关透明降级 | `forced-colors` 5 token、关玻璃阴影、留 1px 边框 | `@media (forced-colors: active)` 无 DOM 等价；nsh 未暴露 forced-colors 事件 | ⚠️ 需静态 hc-* token 常量 + 系统主题检测兜底，见 §5 |

### 2.3 DWM / 系统原生设置：nsh 未覆盖，必须诚实处理

`01-visual-system.md §5.2` 要求设置 `DWMWA_CAPTION_COLOR` / `DWMWA_BORDER_COLOR` / `DWMWA_USE_IMMERSIVE_DARK_MODE`。核查结果：

- nsh `Window` 已提供 `frame`/`titleBar`/`backdrop`/`shadow`/`transparent`/`TitleBar` + `desktop={{windowControl}}`（自绘按钮命中系统控件，Win11 贴靠布局可用）——**这层已覆盖标题栏占位与系统按钮命中**。
- 但 nsh **没有暴露任何 DWM 属性 API**（`grep` 全仓无 `DWM*`）。`ext/qingqi-native` 只导出 `Json/Qr/Image/Net/Capture/Db/Display` 七个纯业务模块，无窗口系统模块。

落地结论（三选一，按成本排序）：

| 方案 | 做法 | 取舍 |
|---|---|---|
| A（推荐先做） | 依赖 nsh `backdrop` + `transparent` + 自绘 `TitleBar` 已实现「无蓝 caption」观感 | 零改造；但 DWM border 像素级着色不可控，深色边框可能有 1px 系统色残留 |
| B | 在 `ext/qingqi-native/src/lib.rs` 新增 `#[module] WindowSys`，Win 分支用 `windows-sys`/`windows` crate 调 `DwmSetWindowAttribute` | 可控但需拿窗口句柄（HWND）——nsh 未暴露 HWND 给扩展，需与 nsh 上游协调，**列为阻塞项** |
| C | 放弃 DWM 精调，接受方案 A 的 1px 差异 | 记为已知降级（§5） |

**`Alt+Enter` 全屏冲突**：`keymap.bind` 的平台保留键列表含 `F11`/`Alt+F4`（不含 `alt+enter`），文档明确「platform consumes a key that fires a binding, unless passThrough」——即 nsh 应用级绑定会先消费 `alt+enter`，理论上先于 Win 全屏切换。仍需真机验证（§4）。

---

## 3. 三张新增 + 八张调整的具体改动清单（对应 02 §8）

### 3.1 三张新增稿（§8.1 P1）

**N1 · 28 插件工作台** — `src/builtin/plugin-workbench.tsx`（逻辑已齐）
- [ ] 布局改 42%/58% 左右分栏，行高 56；左行 = 名称 + 来源徽标（内置/构建期/运行期）+ id·type（mono 10.5）
- [ ] 右详情只放高频四项（名称 15 / 描述 11 / id mono / 来源），其余进「更多」折叠；不另开窗口
- [ ] 操作行：测试运行（主按钮）/ 打包为 JSON（次级）/ 卸载（danger 文字，仅运行期可见）
- [ ] 安装区 `font-mono 10.5` 多行 + 「安装并重扫」；扫描结果逐行 ✓/✗ + id + message
- [ ] 加载错误区 danger 描边卡；状态栏「N 个插件 · 运行期 M 个」+ 操作回执
- [ ] 卸载确认复用 `ConfirmDialog`（25，danger）；14b 插件管理加入口

**N2 · 29 Win 托盘 pill** — `App.tsx` + 新增 `src/host/TrayPill.tsx`
- [ ] 新 popup 窗口：`kind:"popup"`、`level:"floating"`、层级低于启动器、`taskbar:false`、宽 240×高 28、16 圆角
- [ ] 内容 `↓ {rx} · ↑ {tx}`（tabular-nums，复用 `formatRate`/`trayRateText`）；位置主屏托盘上方 8px
- [ ] 材质 Acrylic 卡片；HC/关透明→`surface_card` 92% 实底 + 1px 描边
- [ ] 状态映射：图标+文字=pill+图标、仅图标=tooltip、仅文字=只 pill；默认关；点击展开 20；不抢焦点
- [ ] a11y：`aria-label="网速：下行 X，上行 Y"`

**N3 · 30 命令面板** — `Launcher.tsx`
- [ ] `palette` action 展示空查询全部命令；placeholder「全部命令」；右侧类型标统一「命令」
- [ ] 标题「全部命令 · N」；Esc 关闭面板但保留启动器输入；双平台状态栏文案

### 3.2 八张调整稿（§8.2）

| 稿 | 调整项（逐条对应 §8/§3.1） | 文件 |
|---|---|---|
| 03 | 度量已吻合，补 win 列表 12px gutter + 状态栏两套文案 + 材质两态注记 | `Launcher.tsx` |
| 09b | **A1**：设置条→独立层；补优先级/计划任务/全局请求头/导入导出；原字段全保留 | `download-manager/view.tsx` |
| 14 | 快捷键页两套键位文案 + `Alt+Space` 冲突 11px 说明行；语义列共用 | `SystemSettings.tsx` |
| 16 | 键盘模型加 Windows 键位列（与 mac 逐行对齐）；`⌘`→`Ctrl`、`↵`→`Enter` 等 | `Controls.tsx`（键盘模型组件） |
| 19 | **A2**：错误回传通道 + 就地展开错误行（danger 8% + 左 2px）+ 三行文案 + 三动作绑定；**A3**：无结果副文案统一 | `Launcher.tsx`、`States.tsx` |
| 20 | 「样式」组加 Windows-only 说明行；网速形态指向 29 | `TraySettings.tsx` |
| 23 | 补 `⌘C/⌘O/⌘S/⌘V`（win Ctrl+*）四动作绑定；结果区元信息保留 | `qr-code/view.tsx` |
| 24 | 平铺列表→按域名聚合 + 树形/列表切换 | `http-capture/view.tsx` |

### 3.3 双平台出稿执行项（§8.2/§8.3，逐屏勾选）

- [ ] 每屏 Windows 变体标四处差异（140px / 12px / 8·0 / 状态栏文案），按 02 §5.3 清单；设计稿已逐屏标注为注释条
- [ ] 03/04/19 双平台同稿 + Acrylic/HC 降级两态；25 不翻转；26 语义沿用
- [ ] 三栏屏（05/06/07/08/09/14）核对 216/232→204/220、332→320、1000/900 阈值
- [ ] `scrollbar-gutter: stable` + gutter 12（mac 0）；Win10 自绘统一 12
- [ ] `@media (forced-colors: active)` 5 个 hc-* token（见 §5 的 nsh 限制）
- [ ] 图标全部 `currentColor`；选中左条 3px、错误态 2px 区分写入 token 说明

---

## 4. `Alt+Space` / `Alt+Enter` 全局截获可行性

### 4.1 当前实现（两条路，机制不同）

`App.tsx` 已有两处键盘注册，**必须区分**：

1. **全局热键（跨应用、启动器未聚焦也能呼出）** — `GlobalShortcut.register`：
   ```
   App.tsx:113  GlobalShortcut.register(current.launcherKey, showLauncher)   // 默认 "alt+space"
   App.tsx:115  GlobalShortcut.register(current.clipboardKey, ...)            // 默认 "alt+v"
   ```
   键位来自 `prefs.launcherKey`（`src/core/prefs.ts:50`，默认 `alt+space`），14 设置页可改键 + 恢复默认（改后 effect 自动 `unregisterAll` 再注册，已实现）。

2. **应用内键盘模型（稿 16，任何焦点/窗口）** — `keymap.bind`：
   ```
   App.tsx:190  keymap.bind({escape, "mod+k", "mod+,", "mod+r"}, {scope:"app", when:"always"})
   ```
   `when:"always"` 是关键——启动器输入框 autoFocus，若用默认 `notEditing`，Esc 在输入框聚焦时失效（代码注释已说明此坑）。

### 4.2 `Alt+Space` 可行性

- **风险**：Windows 默认把 `Alt+Space` 占为窗口系统菜单（02 R1）。`GlobalShortcut.register` 是 OS 级注册，**与系统菜单谁先拿到取决于注册时机与系统策略**；nsh 文档未承诺能抢占系统保留组合。
- **结论**：**必须真机验证**（Windows 10/11 各一）。若被系统抢先：
  - 备选 `Ctrl+Space`（需用户确认，写进 14 设置页改键入口，因 `launcherKey` 已是偏好字段，改键成本为零）；
  - **不推荐** `Win+Space`（输入法占用）；
  - 14 设置页把冲突原因写成 11px 说明（已在 `SystemSettings.tsx` 有 `Alt+V 被占用` 的同类文案可复用）。
- 应用内 `keymap.bind("alt+space", ...)` 可作为第二道防线（启动器已聚焦时），但**不能替代**全局热键。

### 4.3 `Alt+Enter` 可行性

- Windows `Alt+Enter` 常为「切换全屏」。nsh `keymap.bind` 文档：keystroke 合法（明确列出 `"alt+enter"` 示例），平台保留列表为「mac: Cmd+Q/H/M、Ctrl+Cmd+F；其他: Ctrl+Q、Alt+F4、F11」——**`alt+enter` 不在保留列表**，且「platform consumes a key that fires a binding, unless passThrough」。
- **结论**：应用级 `keymap.bind("alt+enter", 开窗, {scope:"app", when:"always"})` 应先消费该键，理论上先于全屏切换；**仍需真机验证**。绑定后不要在别处再绑同键（「newest that may fire runs」）。

### 4.4 建议的落地顺序（P0）

1. 真机跑一遍：Win10/Win11 下 `alt+space` 全局呼出是否被系统菜单抢；`alt+enter` 是否触发全屏。
2. 通过 → 沿用默认键位；失败 → 改 `prefs.launcherKey` 默认值为 `ctrl+space`（带用户确认弹窗），14 页提供改键。
3. 把验证结果回填 02 §6.3 与 16 键盘模型注记，避免用户误判为 bug。

---

## 5. 诚实的「做不到 / 需降级」清单

> 不假装都能实现。以下 9 项按影响面排序，均已在设计稿以注记或形态说明呈现。

| # | 项 | 现状 / 原因 | 降级方案 / 需要什么 |
|---|---|---|---|
| 1 | **每窗口独立 Dock 图标**（G08） | GPUI 版用 dock agent 给每个插件窗口独立 Dock 图标；nsh `<Window taskbar>` 把所有窗口归入主 app | **接受降级**：插件窗口不显示独立 Dock 图标，统一归主 app；设计稿已按此呈现。若要恢复需 nsh 上层的多 dock icon 能力，**当前做不到** |
| 2 | **Win 托盘常驻文字通道**（T03/T06） | macOS 菜单栏 title 可带实时网速文字（`Tray.set({title})`），Windows 通知区无原生 title 文字通道；`App.tsx:142` 的 `title` 在 Win 无效 | 采纳 02 §6.4 决策：新稿 29 **置顶 pill**（默认关、可关）+ tooltip 兜底；pill 可能被系统策略隐藏/抢焦点 → 层级低于启动器、跟随主屏、默认关 |
| 3 | **DWM 三属性精调**（§2.3） | `DWMWA_CAPTION_COLOR`/`BORDER_COLOR`/`USE_IMMERSIVE_DARK_MODE` 需 HWND + Win32 API；nsh 未暴露 HWND 给扩展，`ext/qingqi-native` 无窗口系统模块 | 方案 A：依赖 nsh `backdrop`+`transparent`+自绘 `TitleBar` 已实现无蓝 caption 观感；**border 1px 系统色残留为已知降级**。方案 B 需 nsh 提供 HWND（阻塞，列上游需求） |
| 4 | **Win10 Mica / Acrylic TintColor** | `Backdrop` 抽象按平台映射；Win10 无 Mica→自动 solid（可接受）；但 Acrylic 的 `TintColor=accent_tint` 无法从 TSX 指定 | Win10 用 solid `surface_canvas`（已符合 01）；Acrylic 用系统默认 tint，**青瓷 tint 无法精确注入**。若要精确需 nsh 暴露材质参数或 ext 调 WinRT（做不到）|
| 5 | **forced-colors（HC）自动检测** | 浏览器 `@media (forced-colors:active)` 无 nsh 等价；nsh 未暴露 HC 事件 | 静态补 5 个 `hc-*` token 常量；`forced-colors` 下关玻璃/阴影、留 1px 边框与度量**只能靠系统高对比度主题 + 深色模式近似**，无法逐控件触发 HC 态 |
| 6 | **Win 托盘 pill 层级与点击范围** | popup 窗口可能被任务栏/通知区遮挡；点击 pill 展开 20 需命中测试 | pill 默认关、可关；层级 `floating` 低于启动器；多显示器跟随主屏；不常驻抢焦点。极端情况只保留 tooltip |
| 7 | **mac 自定义图片防窥背景**（P01-3） | GPUI 归档稿有「自定义图片背景」，nsh anti-peeping 仅实现全屏遮罩 + 自定义文字 | 保留全屏遮罩 + 文字；图片背景为既有 ⚠️ 降级，本次不补，稿 15 注记 |
| 8 | **SSH FTP / FTPS**（P10-5/6） | 归档基准有，当前 nsh ssh 仅 SSH/SFTP | 维持降级；07 稿只呈现 SSH/SFTP，协议能力缺口在功能表已标 ⚠️ |
| 9 | **`/` 聚焦搜索在 Win 输入框被吞** | Win 输入法/文本框可能吞 `/`（02 §5.1 中风险） | 保留 `/` 聚焦 + 提供替代入口（点击搜索框、`⌘K`→`Ctrl+K`）；14 页提示；不改语义 |

> 另需注意（非「做不到」，是「边界纪律」）：执行错误态 19 / 抓包树 24 / 二维码快捷键 23 / 下载设置 09b 四项是**稿有软件无**，属本次 §8.1 的补实现项，不是降级；完成 §3 清单后即从 ❌ 转 ✅。

---

## 6. 验收对照（02 §8.4）

- [ ] 133 项功能逐项对照 02 §2，8 个界面元素缺口（§3.2）全部有稿或有明确降级说明（本文 §5）
- [ ] 四条实测链路（02 §4.4）双平台成立，尤其 Alt+Space / Alt+Enter 真机验证（§4.4）
- [ ] 27 张稿内容区 1:1 复用，只补 Windows 外框变体；「只收纳不删除」逐屏通过
- [ ] 对比度两处 ⚠️（ink_tertiary 3.19:1、accent/tint 4.13:1）不扩大使用范围；选中行 3px 与错误态 2px 不混用
- [ ] a11y（02 §7.2–7.5）逐项通过：listbox/option + aria-selected、aria-live、焦点环 2px、危险项 Enter 不触发
- [ ] 视觉稿 `03-ui-design.html` 在浏览器直接打开，平台/主题切换正常，28 张界面齐全、差异标注到位

---

> 本文件是 Phase 3 的实现契约。与 01/02 冲突时：视觉/token 以 01 为准、功能覆盖以 02 为准；任何代码改动需同步回填本文落点表与 §5 降级清单，避免「稿、映射、代码」三处漂移。
