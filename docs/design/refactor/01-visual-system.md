# 01 · 双平台视觉方向与规范（Phase 1 / 视觉架构）

> 状态：Phase 1 交付物 · 供 Phase 2（ux-ui-designer）与 Phase 3（frontend-engineer）直接消费
> 基准：旧设计规范（原 `docs/design/README.md`，已清理）、`tokens/tokens.css`、`tokens/tokens.json`、旧设计稿 01/03/05/27（已清理）。
> 说明：文中 `README` 与 `reference/NN` 是旧设计资料的引用标记，对应文件已按「只保留最新设计稿」清理，有效结论已并入本文。
> 范围：只定视觉方向与平台映射；不做功能盘点（Phase 2），不写组件代码（Phase 3）

---

## 0. 30 秒摘要

| 项 | 结论 |
|---|---|
| 总方针 | **语义层统一，宿主层原生**：20 个色 token、4 个圆角 token、4px 间距标尺、信息密度、图标 100% 跨平台一致；字体族、窗口控件、系统材质、滚动条、快捷键符号、系统对话框按平台原生 |
| 视觉语言 | 延续「暖白纸感 + 青瓷 `#3E7C74` + 1px 细描边」，不换色、不加第二强调色 |
| 唯一强调色 | 青瓷 Light `#3E7C74` / Dark `#8BBDB4`，13 个插件共用 |
| 不变骨架 | 标题栏 44 / 状态栏 26 / 圆角 6-10-14-16 / 行高 44·58 / 4px 间距标尺 |
| 平台分界 | 启动器浮层双平台都用我们的 16px 圆角容器；插件窗口 Windows 跟随系统外框（Win11 8px / Win10 0px），内容区仍用我们的 token |
| 新增 token | 5 组 22 项（材质 6 / 排版 4 / 窗口与滚动条 4 / 语义前景 3 / 高对比度 5），见 §4；既有 20 个色 token **不动** |
| 硬风险 | ① `Alt+Space` 与 Windows 窗口系统菜单冲突 ② 现有文档两处度量冲突（§6.1） ③ `ink_tertiary` 仅 3.19:1，Windows ClearType 下更明显 |

---

## 1. 视觉方向结论

### 1.1 主张：延续，不重构

明确主张：**保留「静默仪器」语言，把平台差异收敛到宿主层（shell），不动内容层（content）。**

| # | 理由 | 可验证依据 |
|---|---|---|
| 1 | **效率工具定位决定低刺激视觉**。设计系统的自我定义是「青瓷为信号，宣纸为底，键盘优先，装饰退后」。启动器是高频、秒级呼出的一屏八行界面；任何平台原生的高饱和强调色（Windows 蓝 `#0078D4`）进入这 8 行，都会淹没「当前选中项」的信号。单一青瓷是功能性的，不是装饰性的。 | `reference/03`：8 行等高 58，仅首行有青瓷左条 + tint 底 |
| 2 | **双平台一致性直接降低 27 张稿的重构成本**。20 个色 token + 4 个圆角 token 保持平台无关，27 张稿的内容区可一份两用；真正需要出 Windows 变体的只有窗口外框、标题栏控件、材质、快捷键提示四处。换色等于 27 张稿全部作废重出。 | `tokens.css` 20 变量 Light/Dark 双档 + `reference/27` 深色对照 |
| 3 | **「纸 + 墨」是平台中性的隐喻**。它不依赖 macOS 毛玻璃，也不依赖 Windows Fluent 材质：macOS 用 `underWindowBackground` 承载宣纸色，Windows 用 Mica 承载宣纸色，观感同源但实现原生。 | 旧设计规范 §4 玻璃配方 + 旧版对照 §5b 已落地的真模糊实现 |

### 1.2 明确「避免什么」

| 不要做 | 原因 |
|---|---|
| Windows 换成 Segoe/Fluent 默认蓝强调色 | 破坏唯一强调色纪律，13 个插件会各自染色 |
| 把圆角统一改成 Win11 的 4/8px | `6-10-14-16` 是品牌签名；只在**窗口外框**跟随系统 |
| 给 Windows 另出一整套色板 | 两份色板必然漂移；只补材质 / 高对比度 token |
| Windows 主窗口套 Acrylic | Mica 用于主窗（省电、可读），Acrylic 只给启动器浮层 |
| 深色沿用白色半透明玻璃 | 深底发灰；Dark 用 85% 不透明 + 白描边 12% |
| 把 ⌘ / ⌥ 符号原样搬到 Windows | 肌肉记忆错误；**符号随平台，语义不随** |
| 新增彩色图标或填充色块 | 现有 16 枚 24px 线性 1.6px `currentColor` 图标两平台通用 |

### 1.3 对比度校验（按现有 token 计算，作为下游红线）

| 组合 | 对比度 | 判定 | 用法约束 |
|---|---|---|---|
| `ink_primary #1A1A1A` / `surface_canvas #F8F6F2` | 16.1:1 | ✅ AAA | 正文 / 标题 |
| `ink_secondary #5C5C5C` / `surface_canvas` | 6.20:1 | ✅ AA | 副文案 / 表值 |
| `ink_tertiary #8E8A83` / `surface_canvas` | 3.19:1 | ⚠️ 未达 4.5:1 | **仅** 11px 标签 / 时间戳等非关键信息；关键值改用 `ink_secondary`。既有风险，非本次引入，Windows ClearType 下会更明显 |
| `accent_primary #3E7C74` / `surface_card #FFFFFF` | 4.84:1 | ✅ AA | 强调文字 / 焦点环 |
| `#FFFFFF` / `accent_primary`（Light 主按钮） | 4.84:1 | ✅ AA | Light 主按钮文字用白 |
| `accent_primary` / `accent_tint #E4EFEC` | 4.13:1 | ⚠️ | **选中行文字用 `ink_primary`**；青瓷只做 2px 左条与图标，不要青瓷字压 tint 底（`reference/03` 已是此做法） |
| Dark `ink_primary #F2EFE9` / `#141413` | 16.3:1 | ✅ AAA | — |
| Dark `accent #8BBDB4` / `#141413` | 8.95:1 | ✅ AAA | — |
| `#141413` / Dark `accent #8BBDB4`（Dark 主按钮） | 8.95:1 | ✅ AAA | Dark 主按钮文字用**深色墨**，不要用白 |

---

## 2. 双平台视觉差异对照表

> 左列 macOS = 现有设计稿基准；Windows = 目标。**统一策略**列即 Phase 2/3 的执行指令。

| 维度 | macOS（基准） | Windows（目标） | 统一策略 / 落地动作 | 影响面 |
|---|---|---|---|---|
| **系统 UI 字体** | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC"` | `"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei"` | 两套 `font-family` 用 `[data-platform]` 切换；**字号数值不变**，只调字重与行高（见下行）。新增 `--qingqi-font-ui` | 全局，尤其标题栏与状态栏 |
| **中文渲染 / 字重** | PingFang SC 天然有 400/500/600，字形轻、描边细 | Microsoft YaHei 无 500，500 会被 400/700 合成导致相邻行粗细跳变；ClearType 字面更重 | 正文 400、强调 **600**；CJK 禁用 500。新增 `--qingqi-weight-emphasis: 500 / 600`。避免 0.5px hairline 与极细字 combo | 全部中文字 |
| **字号 / 行高** | 11 / 12 / 13 / 15 / 20，字重 400/500/600（不用 700） | 同字号，但 SF 与 YaHei 的 ascender 不同，倍行高会产生 1–2px 位移 | 行高写**固定 px**：11→16、12→17、13→19、15→22、20→28。新增 `--qingqi-line-height-scale`。计数/耗时/体积加 `font-variant-numeric: tabular-nums`（API 调试器 142ms / 2.4KB 会跳字） | 行高 44/58、状态栏、表格 |
| **等宽字体（CODE 12）** | `"SF Mono", Menlo, monospace` | `"Cascadia Mono", Consolas, monospace` | 新增 `--qingqi-font-mono`；12px 不变，JSON / URL / hash 一律用 mono | JSON 解析、cURL、请求体 |
| **标题栏 / 窗口控件** | 自绘 44px；左侧交通灯 12px、间距 8、左内边距 13px，标题文字从 x≈78 起 | 保留自绘 44px；Win11 三按钮 3×46=138px（Win10 3×45=135），右内边距 16，**右侧预留 140px**；左侧 16px | 标题文字不得进入控件占位区（mac 左 78 / win 右 140）。启动器浮层两平台都**无**标题栏控件。Windows 必须覆盖 DWM 默认蓝色 caption/border | 所有插件窗口，05/06/07/14 最明显 |
| **窗口圆角 / 外框** | 窗口 16px，自绘含阴影 | Win11 系统外框 8px、Win10 0px | **插件窗口外框跟随系统**（新增 `--qingqi-window-radius-outer: 16 / 8 / 0`）；内容区卡片仍用 10/14；**启动器浮层双平台都用 16px** | 窗口边框、阴影衔接 |
| **材质 · 浮层（启动器/内联）** | `NSVisualEffectView`，`underWindowBackground` + `behindWindow`，blur 30；SOLID `#FFFFFF` 0.56；白描边 0.85/1px；内阴影白 0.7 0/1/2；投影 `rgba(41,43,41,.20)` 0/28/70/-16 | Acrylic（Win11 Mica/Acrylic 体系）；Tint 用 `accent_tint` 而非纯白；Light base 0.85 + tint 0.20；关透明效果或高对比度时降级 `surface_card` 92% | **只用于悬浮桌面的层**（启动器 03/04/19）。mac 保留现有真模糊实现；win Acrylic 复用材质 token。两套都要求「背后有内容」，否则降级实底 | 03 / 04 / 19， Hardy 风险点 |
| **材质 · 主窗** | 窗口内面板一律实底 `surface_canvas`，禁止套玻璃（否则层级糊） | 主插件窗用 Mica（桌面壁纸染色，Light `#F8F6F2` / Dark `#141413`）；窗口内面板仍实底 | 主窗 Mica、浮层 Acrylic、**面板永远实底**。Win10 无 Mica → solid `surface_canvas`。不得在主窗内叠 Acrylic | 05–15、20–26 |
| **阴影 / 描边** | 单层浅阴影 0/28/70/-16 `rgba(41,43,41,.20)` + 1px `border_subtle` | 阴影更紧：`0 8px 24px -8px rgba(0,0,0,.18)`；1px 描边保留 | 阴影分平台 token；**描边不改色、不改细**。125%/150% 缩放时 1px 必须落在物理像素上，禁用 0.5px；`border_subtle` 在白底 125% 下可能丢失，靠物理像素对齐解决而非加粗 | 卡片、输入框、弹层 |
| **滚动条** | 悬浮 overlay，滚动时出现、自动隐藏，不占布局宽度（gutter 0） | 常驻窄条 12px（Win10 原生 17px） | `scrollbar-gutter: stable` + 新增 `--qingqi-scrollbar-gutter: 0 / 12px`；Win10 建议自绘统一到 12px。**Windows 可用内容宽度少 12px**，216/232 侧栏与 1000/900 阈值需 Phase 2 复核 | 所有长列表：05/06/08/09/10/14 |
| **深色模式** | 20 个 token 的 Dark 档；底 `#141413`、卡 `#1C1C1A`、描边 `#2C2B27`；玻璃改 85% 不透明 + 白描边 12%；accent 提亮 `#8BBDB4`，单屏 ≤3 处 | **同一套 Dark token，100% 复用**；Dark Acrylic base `#1C1C1A` 85% + tint `#283836` 20%；`DWMWA_USE_IMMERSIVE_DARK_MODE=1` | 只给材质 token 分平台，色 token 不分。`README §5b` 深色纪律原样保留；跟随系统主题 + 设置 14 的 System/Light/Dark 三态已有 | 27 全量 |
| **强调色 / DWM** | 系统不接管窗口着色，青瓷直达 | DWM 默认画蓝色 caption 与 border，会污染界面 | `DWMWA_CAPTION_COLOR = surface_canvas`、`DWMWA_BORDER_COLOR = border_subtle`（Win11 22000+）。**不允许**接受系统蓝；13 插件仍只有一个青瓷 | 窗口边框、焦点环、主按钮 |
| **高对比度 (HC)** | 无等价强制模式 | `forced-colors: active` 会覆盖所有自绘色，玻璃与阴影失效 | 新增 5 个 `hc-*` 系统色 token；HC 下关 `backdrop-filter`/`box-shadow`，保留 1px 边框与全部度量；图标 `currentColor` 自动跟随 | 全量降级态 |
| **DPI / 缩放** | Retina 逻辑点 = 2x 物理像素 | 100/125/150/175/200% 缩放，1px 描边可能落在半像素 | 所有尺寸用**逻辑 px（DIP）**，禁止物理 px；验收矩阵 100/125/150/200%；1px 描边做物理像素对齐 | 全局，尤其在 125% |
| **快捷键符号 / 键位** | `⌥Space` `⌘K` `⌘,` `⌘R` `⌥↵` `↵` `⌘V` `⇧⌘C` | `Alt+Space` `Ctrl+K` `Ctrl+,` `Ctrl+R` `Alt+Enter` `Enter` `Ctrl+V` `Ctrl+Shift+C` | **语义不变、符号随平台**；状态栏（26）与空态/错误态提示出两套文案；`↵` 在 Windows 写 `Enter`。`Alt+Space` 必须先于系统窗口菜单截获（§6.3） | 启动器状态栏、19b、23、快捷键设置页 |
| **系统对话框** | 原生 NSOpenPanel/NSSavePanel、权限弹窗 | 原生 Win32 通用对话框 | 文件选择 / 保存 / 权限 / 字体 → 各平台原生。**确认对话框 25 保持自绘且两平台同结构**：取消左、确认右、默认焦点在取消（恰好同时符合 mac 与 Win 惯例，无需翻转） | 25、21、22、导入导出 |
| **托盘 / 菜单栏** | 顶部菜单栏 16px 模板图标 + 网速文字 | 底部通知区 16px 图标，文字只在 tooltip | 网速常驻显示无原生等价物；Windows 需独立浮窗/pill，形态由 Phase 2 定。图标仍用 `tray.svg` 模板风格 | 20 托盘设置、网速展示 |
| **图标** | 16 枚 24×24 线性 1.6px、`currentColor`、无填充色块 | 同左；HC 下 `currentColor` 自动跟随系统文字色 | 图标集完全共用，禁止写死 `fill`；强调色不进入图标本体 | 全量 |

---

## 3. 统一 vs 差异决策原则

### 3.1 三问判定规则（新增界面遇到分歧时按序问）

| 顺序 | 问题 | 命中则 |
|---|---|---|
| Q1 | 它是**品牌 / 内容语义**吗（颜色、圆角、间距、密度、图标、文案、键位语义）？ | → **统一**，沿用现有 token 与 27 张稿结构 |
| Q2 | 这个像素**由操作系统所有**吗（标题栏按钮、caption 配色、系统字体、滚动条、对话框、菜单栏、DWM 材质）？ | → **原生**，用平台实现，但用我们的 token 上色 |
| Q3 | 弄错会**破坏用户肌肉记忆**吗（⌘/Ctrl、↵/Enter、Esc 层级）？ | → **原生**，符号与键位随平台，语义不随 |
| 兜底 | 以上都不命中 | → **统一**（默认不引入平台分叉） |

### 3.2 清单

| 必须跨平台一致（内容层） | 必须平台原生（宿主层） |
|---|---|
| 20 个色 token（Light/Dark 双档）与唯一青瓷强调色 | 系统 UI 字体族与中文字重补偿 |
| 4 个圆角 token（6/10/14/16）；启动器浮层 16px | 插件窗口外框圆角（Win11 8 / Win10 0） |
| 4px 间距标尺；控件高 28/32/36/44 | 标题栏按钮布局（mac 左 78 / win 右 140） |
| 标题栏 44 / 状态栏 26 / 行高 44·58 / 导航栏 216–232 | DWM caption/border 着色、深色模式系统标志 |
| 信息密度与三栏/双栏结构；内联 vs 开窗判据 | 材质实现（mac NSVisualEffectView / win Mica+Acrylic） |
| 16 枚线性图标与 1.6px 描边 | 滚动条行为与 12px gutter |
| 组件状态逻辑、三态结构、确认对话框 25 的按钮顺序 | 快捷键**符号**、系统对话框、托盘位置 |
| 文案语气（陈述原因 + 给下一步，不写「抱歉」） | DPI 缩放补偿与物理像素对齐 |

> 一句话：**内容层一份稿，宿主层两套壳，token 是接缝。**

---

## 4. 视觉 token 扩展建议

> 既有 20 个色 token + 4 个圆角 token **保持不变**。下表为新增，共 5 组 22 项；凡带 Light/Dark 的必须双档同时补。
> 命名沿用 `--qingqi-*` 前缀，与 `tokens.css` / `tokens.json` 同步（DTCG `modes` 结构）。

### A. 材质 token（6 项）—— 解决 mac 真模糊 / win Acrylic-Mica 的映射

| 新增变量 | Light | Dark | 用途 / 平台差异 |
|---|---|---|---|
| `--qingqi-material-layer-base` | `rgba(255,255,255,0.56)`（`surface_card` 56%） | `rgba(28,28,26,0.85)`（`surface_card` 85%） | 启动器/内联浮层底；mac 由 `NSVisualEffectView` 实现，win 由 Acrylic 实现 |
| `--qingqi-material-layer-tint` | `rgba(228,239,236,0.20)`（`accent_tint` 20%） | `rgba(40,56,54,0.20)`（`accent_tint` Dark 20%） | Win Acrylic `TintColor`，用青瓷系而非纯白；mac 侧置 0（不使用） |
| `--qingqi-material-layer-stroke` | `rgba(255,255,255,0.85)` | `rgba(255,255,255,0.12)` | 浮层 1px 高光描边，两平台同值 |
| `--qingqi-material-layer-shadow` | `0 28px 70px -16px rgba(41,43,41,0.20)` | `0 28px 70px -16px rgba(0,0,0,0.55)` | 浮层投影；沿用 `README §4` 数值，Dark 仅加深 |
| `--qingqi-material-window-base` | `#F8F6F2`（= `surface_canvas`） | `#141413`（= `surface_canvas`） | Win 主窗 Mica 底色 / 关透明与 Win10 的 solid 回退 |
| `--qingqi-material-blur-radius` | `30px` | `30px` | mac blur radius；win Acrylic 无对应参数，忽略即可 |

### B. 排版 token（4 项）—— 解决字体替换造成的位移

| 新增变量 | macOS | Windows | 用途 |
|---|---|---|---|
| `--qingqi-font-ui` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif` | `"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif` | 全局正文 |
| `--qingqi-font-mono` | `"SF Mono", Menlo, monospace` | `"Cascadia Mono", Consolas, monospace` | CODE 12：JSON / URL / hash / 请求体 |
| `--qingqi-weight-emphasis` | `500` | `600` | 强调字重；Win 侧 CJK 禁用 500 合成 |
| `--qingqi-line-height-scale` | `11→16 / 12→17 / 13→19 / 15→22 / 20→28`（px，两平台同值） | 同左 | 固定 px 行高，抵消 SF 与 YaHei ascender 差异 |

### C. 窗口与滚动条 token（4 项）—— 解决宿主控件占位

| 新增变量 | macOS | Windows | 用途 |
|---|---|---|---|
| `--qingqi-caption-inset-leading` | `78px`（交通灯 13+12+8+12+8+12 ≈ 65，留余量） | `16px` | 标题文字左侧安全起点 |
| `--qingqi-caption-inset-trailing` | `16px` | `140px`（3×46 + 2px 余量） | 标题文字右侧安全边界；Win10 135 也可覆盖 |
| `--qingqi-scrollbar-gutter` | `0px`（overlay 自动隐藏） | `12px`（`scrollbar-gutter: stable`） | 内容区预留，影响三栏可用宽度 |
| `--qingqi-window-radius-outer` | `16px` | `8px`（Win11）/ `0px`（Win10） | **仅插件窗口外框**；启动器浮层固定 16px 不走此变量 |

### D. 语义前景色 token（3 项）—— 封住 §1.3 的两处对比度洼地

| 新增变量 | Light | Dark | 用途 |
|---|---|---|---|
| `--qingqi-on-accent` | `#FFFFFF`（对 `#3E7C74` 为 4.84:1） | `#141413`（对 `#8BBDB4` 为 8.95:1） | 主按钮文字；Dark 用深墨不用白 |
| `--qingqi-on-tint` | `#1A1A1A` | `#F2EFE9` | 选中行/tint 底上的文字（避免 4.13:1 的青瓷压 tint） |
| `--qingqi-focus-ring` | `#3E7C74`（alias `accent_primary`） | `#8BBDB4` | 2px 焦点环 + 2px offset，两平台同规则 |

### E. 高对比度 token（5 项）—— Windows `forced-colors: active` 专用

| 新增变量 | 值（系统关键字色，无 Light/Dark 十六进制） | 用途 |
|---|---|---|
| `--qingqi-hc-canvas` | `Canvas` | 底色 |
| `--qingqi-hc-text` | `CanvasText` | 正文 / 图标（`currentColor`） |
| `--qingqi-hc-accent` | `Highlight` | 选中态 / 主按钮底 |
| `--qingqi-hc-accent-text` | `HighlightText` | 主按钮文字 |
| `--qingqi-hc-border` | `CanvasText` | 1px 描边（仍保留，不因 HC 丢失层级） |

> HC 下同时：关闭 `backdrop-filter` 与 `box-shadow`；保留全部度量、栅格、图标尺寸；状态仍用「文字 + 小圆点 + 底纹」而非大色块。

---

## 5. 给下游的视觉交接清单

### 5.1 → ux-ui-designer（Phase 2）

- [ ] 27 张稿的**内容区 1:1 复用**，不改色、不改密度、不加第二强调色；只补 Windows 外框变体。
- [ ] 每屏 Windows 变体标注四处差异：标题栏右 140px 系统按钮占位 / 12px 滚动条 gutter / 外框圆角 8(Win11)·0(Win10) / 状态栏快捷键文案。
- [ ] 启动器 03/04/19 双平台**同稿**（16px 圆角浮层）；另标 Acrylic 实现态与 HC 降级实底两态。
- [ ] 状态栏 26 与空态/错误态出两套快捷键文案（§2「快捷键符号」行）；Windows 把 `↵` 写成 `Enter`。
- [ ] 确认对话框 25 两平台同稿：取消左、确认右、默认焦点在取消，**不需要**为 Windows 翻转。
- [ ] 通用三态 26 与子态 19–24 沿用现有 danger/success/warning 语义，错误态仍是 danger 8% 底 + 2px 左条。
- [ ] 补 Windows 托盘形态：通知区 16px 图标 + tooltip；网速常驻显示形态待定（§6.4）。
- [ ] 三栏屏（05/06/07/08/09/14）按 Windows 少 12px 可用宽度复核断点与 1000/900 阈值。
- [ ] 任何新增界面先确认是否需要新 token；禁止硬编码色值，新语义色必须同时补 Light/Dark。

### 5.2 → frontend-engineer（Phase 3）

- [ ] 两套 `font-family` 用 `[data-platform="macos|windows"]` 切换；字号数值不动，行高写固定 px；数值列 `tabular-nums`。
- [ ] Windows 自绘标题栏 44px：leading 16 / trailing 140；设 `DWMWA_CAPTION_COLOR=surface_canvas`、`DWMWA_BORDER_COLOR=border_subtle`、`DWMWA_USE_IMMERSIVE_DARK_MODE=1`（Win11 22000+）。
- [ ] 启动器 mac 保留现有 `underWindowBackground` + `behindWindow` 真模糊；win 用 Acrylic（TintColor = `accent_tint`）；无透明 / Win10 / HC 时降级 `surface_card` 92% + 同套内阴影与投影。
- [ ] Windows 主插件窗用 Mica；窗口内面板一律实底，禁止在主窗内叠 Acrylic。
- [ ] `scrollbar-gutter: stable` + gutter 12px（mac 0）；Win10 原生 17px 建议自绘统一到 12px。
- [ ] 全局 `Alt+Space` 与 `Alt+Enter` 必须在系统窗口菜单/全屏切换之前截获并消费（§6.3）。
- [ ] `@media (forced-colors: active)` 映射 5 个 `hc-*` token，关玻璃与阴影，保留 1px 边框与全部度量。
- [ ] 1px 描边做物理像素对齐，禁止 0.5px；验收 100/125/150/200% 四档缩放。
- [ ] 图标全部 `currentColor`，禁止硬编码 `fill`；不新增强调色；任何新语义色同时补 Light/Dark。

### 5.3 共同验收

- 对比度按 §1.3 表逐项核对，两处 ⚠️ 不得扩大使用范围。
- 语义层不因平台产生第二套实现：颜色、圆角、间距、图标、状态逻辑、文案语气只有一份。
- 任一平台下，常用链路（`⌥Space → 输入 → Enter`）的视觉反馈（输入光标、选中项青瓷左条、状态栏）位置一致。

---

## 6. 待确认项与风险

| # | 问题 | 现状 | 建议处理 |
|---|---|---|---|
| 6.1 | **度量文档冲突** | 旧设计规范 §3/§6：标题栏 44 / 状态栏 26 / 启动器行高 58 / 输入区 60；旧版对照 §4：启动器 820×604、68 输入区、60 行高、36 状态栏 | 本规范以旧设计规范 + `tokens` 为准；Phase 2 实测当前 nsh 实现后定稿并回填，两套数值不得并存 |
| 6.2 | **字号冲突** | `README §3`：11/12/13/15/20；`reference/01` 海报：DISPLAY 48 / TITLE 28 / META 11.5 | 48/28 是规范海报展示字号，非界面内字号；界面仍用 11–20 阶梯，字重 400/500/600、不用 700 |
| 6.3 | **`Alt+Space` 冲突** | Windows 默认把 `Alt+Space` 作为窗口系统菜单；旧版已注册 `alt+space` 全局热键，但 Windows 行为未验证 | Phase 3 优先验证能否全局截获并消费；若不能，备选 `Ctrl+Space`（需用户确认，不推荐 `Win+Space`，被输入法占用） |
| 6.4 | **Windows 托盘网速常驻显示** | macOS 菜单栏项可带文字；Windows 通知区只有图标 + tooltip，无原生常驻文字 | Phase 2 定形态：tooltip / 小型置顶 pill / 放弃常驻，三选一，给出稿 |
| 6.5 | **HC / 关透明回退** | Acrylic/Mica 在 `forced-colors` 或「透明效果」关闭时强制失效 | 确认 solid 回退后信息密度、层级与可读性与正常态等价，不能出现「平面糊成一片」 |
| 6.6 | **Win10 / Win11 分支** | 外框圆角 0 vs 8；caption 按钮 45 vs 46；Mica 仅 Win11 有 | Phase 3 做版本分支；Phase 2 出稿时以 Win11 为主视图、Win10 为回退注记 |

---

> 本文件是 Phase 1 的视觉契约。与在线原件（https://ardot.tencent.com/file/743681241929296）冲突时，先回来修正本文件与 `tokens/`，再由 Phase 2/3 消费，不要让下游各自解释。
