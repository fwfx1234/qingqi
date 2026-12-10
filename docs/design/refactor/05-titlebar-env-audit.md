# 05 · 标题栏双平台走查 + 环境管理界面规格 + 远程连接 Tab 去除（Phase A 走查定规格）

> 状态：Phase A 交付物 · 供 Phase B（frontend-engineer）直接执行
> 走查对象：`03-ui-design.html`（L43–44 / L68–73 / L170–174 / L191–206 / L297 / L719–772 / L871–906）
> 目视依据：用户截图 `clipboard-2026-12-08T13-55-42-928Z-fe6e256f.png`；2x 实测截图 `/tmp/titlebar-Windows.png`、`/tmp/titlebar-macOS.png`
> 代码依据：GPUI 权威 `archive/gpui/qingqi-feature-api-debugger/src/{view/env.rs,view/request.rs,data_source.rs,manifest.rs}`；TSX 降级 `nsh-app/plugins/api-debugger/view.tsx`
> 参考规范：`01-visual-system.md`（字号 11/12/13/15/20，行高 16/17/19/22/28）；`04-layout-audit.md`（nowrap/flex 根因，已修项不重复）
> 纪律：**只改本文件；不改 HTML/CSS、不重导图**；**"只收纳不删除"**——所有入口保留，仅迁移位置。

---

## 0. 30 秒摘要

| # | 用户问题 | 一句话根因 | 严重度 | 修复落点 |
|---|---|---|---|---|
| 1a | macOS 交通灯/最小化与环境 pill 重叠 | `.win-only{display:none}`(L170) 与 `.winbtns{display:flex}`(L202) **特异性相等**，后者更靠后 → macOS 下 winbtns 没被隐藏，仍占 right:0 的 138px | **P0** | §1.3 组件级显隐规则 |
| 1b | Windows 下系统按钮区塌缩成 46px | `[data-platform="windows"] .win-only{display:inline}`(L171) 特异性 (0,2,0) 压过 `.winbtns{display:flex}`(L202) (0,1,0)，把 flex 改成 inline → 三按钮不并排 | **P0** | 同上（强制 `display:flex`） |
| 1c | pill 内文字与 ✕ 重叠 | 设计稿 pill 是纯文本 `● staging ⌄` 且已有 `nowrap`（L297）；✕ 实为 **winbtns 关闭按钮覆盖其上**。若实现把 pill 拆成复合结构则缺 flex/gap 约束 | **P0** | §1.3 复合 pill 规范 |
| 2 | 缺环境管理界面 | 设计稿只有标题栏 pill + 状态栏文字；GPUI 有完整环境 CRUD，TSX 降级为单环境 | **P1** | §2 新增图卡 **05b** |
| 3 | 远程连接 tab 要去掉 | L875–877 第二行连接标签条需删除；入口按"只收纳不删除"迁到标题栏/状态栏 | **P1** | §3 |

---

## 1. 标题栏双平台走查结论

### 1.1 实测事实复核（本人目视 + team-lead 坐标，2x 截图）

| 平台 | 元素 | 实测位置/尺寸 | 目视结论 |
|---|---|---|---|
| macOS | titlebar | w1092（CSS px） | 交通灯 x293–345、标题 x358–437 正常 |
| macOS | `winbtns` | **x1234–1372，宽 138px** | ❌ **macOS 下仍存在且占位**（本应隐藏） |
| macOS | `envPill` | x1280–1356 | ❌ 完全落入 winbtns 的 138px 区域；右上出现 `⊖ staging ✕` 重叠 |
| Windows | `winbtns` | **x1326–1372，宽 46px** | ❌ 应 138px（3×46），塌缩为 1 个按钮宽 |
| Windows | `envPill` | x1155–1232 | ⚠️ 与按钮区间隙过小，无 2px 安全边 |

> 用户原话截图核对：`—` 与 `●Staging ✕` 挤在一起；`✕` 是 Windows 关闭按钮 `✕` 压在 pill 右缘所致，**不是 pill 自带字符**。设计稿 pill 文案为 `● staging ⌄`（L727），实现显示为 `●Staging ✕`，说明实现层 pill 结构/文案与稿不一致，需按 §1.3 约束。

### 1.2 根因（精确到 CSS 规则与特异性）

| 根因 | 规则对照 | 特异性 | 结果 |
|---|---|---|---|
| **A · mac 未隐藏 winbtns** | `.win-only{display:none}` L170 **vs** `.winbtns{display:flex;...}` L202 | (0,1,0) = (0,1,0)，**L202 源码靠后胜出** | macOS 下 winbtns 以 flex 显示，`--caption-trail` 仅 16px → pill 右缘距窗口边 16px，必然与 right:0/138px 的 winbtns 重叠 |
| **B · win 按钮区塌缩** | `[data-platform="windows"] .win-only{display:inline}` L171 **vs** `.winbtns{display:flex}` L202 | (0,2,0) > (0,1,0)，L171 胜出 | winbtns 被改成 `display:inline`；`gap:0` 与 flex 子项排布失效，绝对定位 inline 被 blockify 后宽度按内容塌缩 → 实测 46px |
| **C · pill 文字与 ✕ 重叠** | `.pill{white-space:nowrap;flex:0 0 auto;display:inline-block}` L297 | — | pill **自身**已 nowrap、不换行；重叠来自外部 winbtns ✕ 覆盖。若实现拆成 `dot+名称+关闭` 复合结构且未给子项 `flex:0 0 auto/gap`，则内部也会重叠 |
| **对照：lights 显隐正确** | `.mac-only{display:inline}` L173 / `[data-platform="windows"] .mac-only{display:none}` L174 **vs** `.lights{display:flex}` L199 | win: (0,2,0)>(0,1,0) ✅ 隐藏；mac: L199 靠后 ✅ flex | 交通灯无需修复，仅需防止被新规则误伤 |

### 1.3 修复规格（给 frontend 的 CSS 代码）

**① 窗口控件显隐 —— 用组件级特异性覆盖，最小侵入（追加在 L205 之后）**

```css
/* ===== 标题栏窗口控件：平台显隐（组件级，杜绝与 L170–174 的通用规则互相覆盖） ===== */
/* 默认 / macOS：隐藏 Windows 按钮，显示交通灯 */
.winbtns.win-only{display:none}                            /* (0,2,0) > .winbtns(0,1,0) → mac 隐藏 */
.lights.mac-only{display:flex}                             /* (0,2,0)；显式 flex，避免被 inline 化 */
/* Windows：仅此处显示系统按钮并强制 flex（覆盖 L171 的 inline），隐藏交通灯 */
[data-platform="windows"] .winbtns.win-only{display:flex}  /* (0,3,0) 最高 → flex，三按钮并排 */
[data-platform="windows"] .lights.mac-only{display:none}   /* (0,3,0) → 隐藏 */
/* Windows 系统按钮区显式定宽，抗内容塌缩；trail 140px 留 2px 安全边 */
[data-platform="windows"] .winbtns.win-only{flex:0 0 auto;width:138px}
```

> 为什么不用 `!important`：会把 L789「⋯ 更多」、L1412 提示块等其他 `.win-only` 元素一并锁死。组件级选择器只影响 `titlebar` 两个控件，风险最低。
> 验收：切换 `data-platform` 后 winbtns 与 lights **互斥**显隐，winbtns 宽度恒 138px、macOS 完全不可见。

**② 双平台共存布局 —— flex 三段式，pill 不进系统按钮区**

```css
/* macOS：trail 16px，winbtns 隐藏后 right 区空出，pill 正常流右缘距边 16px 即可 */
/* Windows：trail 140px（已在 L73 定义），正常流元素右缘距边 140px，永不越入 winbtns 的 138px */
.titlebar{position:relative;min-width:0}
.tb-title{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}  /* 长标题可收缩，不挤压右侧 */
.tb-spacer{flex:1 1 auto;min-width:0}
.tb-right{margin-left:auto;display:flex;align-items:center;gap:8px;flex:0 0 auto} /* 环境 pill 容器 */
```

- 结构顺序（不改 DOM 语义）：`[lead padding] → [lights/winbtns 绝对定位] → tb-title → tb-spacer → tb-right(envPill) → [trail padding]`。
- 若实现未用 `.tb-spacer`，可用 `.tb-right{margin-left:auto}` 达到同样右对齐效果，二选一即可。

**③ pill 内部 nowrap/flex —— 防文字与下拉/关闭按钮重叠（复合实现必做）**

```css
/* 设计稿为纯文本 ● staging ⌄；实现若拆成 点/名称/⌄(或✕) 复合结构，按此约束 */
.env-pill{display:inline-flex;align-items:center;gap:5px;max-width:240px;
          padding:2px 8px;line-height:var(--lh-11);white-space:nowrap;flex:0 0 auto}
.env-pill .dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:var(--success)}
.env-pill .env-name{flex:0 1 auto;min-width:0;max-width:160px;
                    overflow:hidden;text-overflow:ellipsis;white-space:nowrap}  /* 长环境名省略，不溢出 */
.env-pill .env-caret,
.env-pill .env-close{flex:0 0 auto;display:inline-flex;align-items:center;line-height:var(--lh-11)}
```

- 字号遵守阶梯：pill 11px / 行高 16px（L297 已是 11px，`04-layout-audit.md` §6.1 提到旧稿 10px 已修，勿回退）。

### 1.4 高风险交互与降级方案

| 风险 | 触发 | 降级/兜底 |
|---|---|---|
| 显隐规则误伤其他 `.win-only` | 用 `!important` 全局锁 | 仅用组件级选择器，不动 L170–174 通用规则 |
| 超长环境名撑破 pill | 环境名 > 160px | `.env-name` ellipsis + `max-width:160px`；列表悬浮显示全名（`title` 属性） |
| 窄窗口（<900px）标题与 pill 争位 | 面板压缩 | `.tb-title` 先 ellipsis，pill 保持 `flex:0 0 auto` 不收缩；必要时 pill 只显 `● + 名` 隐藏箭头 |

---

## 2. 环境管理界面规格（新增图卡）

### 2.1 落点与编号

| 项 | 规格 |
|---|---|
| **编号** | **05b「API 调试器 · 环境管理」**（推荐）——挂在 `#s05` 下，与既有 `08b 剪贴板·设置层`、`09b 下载·设置层` 命名惯例一致 |
| 备选编号 | `31`——若前端将环境管理做成全局独立界面而非 05 的子面板 |
| 挂载位置 | `03-ui-design.html` 的 `#s05` 图卡之后、`<div class="diffs">` 之前（保持 05 家族连续） |
| 触发入口 | 05 标题栏 `● staging ⌄` pill 点击 → 打开环境管理界面（GPUI `env_editor_window` 为独立窗口，按**插件窗实底**规范，不用玻璃） |
| 返回 | 关闭后回到 05，标题栏 pill 与状态栏「环境 staging · 22 个变量」同步刷新 |

**任务流程图（核心路径）**

```
点击 ●staging⌄
   → 打开「环境管理」
   → ① 左栏：选环境 / 新建 / 复制 / 删除 / 导入 / 导出
   → ② 右栏：编辑 环境名 + base_url + 变量表 + 请求头表
   → ③ 保存 / 重置（notice 反馈）
   → 关闭 → 回到 05（pill & 状态栏同步）
```

### 2.2 界面结构（线框要点）

```
┌─ 标题栏 ──────────────────────────────────────────────── [━ □ ✕ / ●●●] ┐
│ ⚙ 环境管理                    ● staging 已启用                           │
├─ 左栏 240px ──────────┬─ 右栏 自适应 ────────────────────────────────────┤
│ 环境列表              │ 环境名  [ staging                    ]           │
│ ● staging      ⌄(当前) │ base_url [ https://api.staging.shop.com/v1 ]     │
│ ● production          │ ── 变量 ────────────────────── [+ 添加变量]       │
│ ● local               │ ☑ base_url   https://api.staging...   [移除]     │
│ [＋新建][复制][删除]   │ ☑ token      ••••••                  [移除]     │
│ [导入 JSON][导出 JSON] │ ☐ page       1                        [移除]     │
│                       │ ── 请求头 ──────────────────── [+ 添加请求头]    │
│                       │ ☑ Authorization  Bearer {{token}}     [移除]     │
│                       │            [重置]  [保存环境]                    │
├─ 状态栏 ─────────────────────────────────────────────────────────────────┤
│ ● 已切换到 staging · 22 个变量            保存于 14:32 · Ctrl+S 保存      │
└──────────────────────────────────────────────────────────────────────────┘
```

| 区块 | 元素 | 交互/状态 | GPUI 依据 |
|---|---|---|---|
| 左栏·环境列表 | 每项：状态点 + 环境名 + 当前标记 | 单击即切换（`select_environment`）→ reload 右栏输入 + notice「已切换到 X」 | `env.rs:19–26` |
| 左栏·操作 | ＋新建 / 复制 / 删除 / 导入 / 导出 | 新建「新环境」、复制当前、删除需二次确认、JSON 导入导出 | `env.rs:62–120` |
| 右栏·环境名 | 文本输入 | 编辑后需保存 | `env.rs:30–32` / `request.rs:249,258` |
| 右栏·base_url | 文本输入 | 编辑后需保存；影响请求 URL 拼接 | `env.rs:33–35` / `request.rs:250,259` |
| 右栏·变量表 | ☑启用 + var_key + var_value + 移除 | 启用勾选映射 `enabled` 字段；行可增删 | `data_source.rs:62–73` / `request.rs:251–252,260` |
| 右栏·请求头表 | ☑启用 + header_key + header_value + 移除 | 同上 | `data_source.rs:75–86` / `request.rs:253–254,261` |
| 右栏·操作 | 重置 / 保存环境 | 重置 = reload 输入 + notice「已重置环境编辑内容」；保存 = `save_environment_fields_async` + notice「正在保存环境...」 | `env.rs:44–60` |
| 状态栏 | notice + 保存状态 + 快捷键 | `aria-live` 播报 notice；快捷键双平台文案 | `env.rs:24,54,59` |

### 2.3 双平台差异标注

| 维度 | macOS | Windows |
|---|---|---|
| 窗口/浮层 | 独立插件窗（实底），交通灯左上 | 独立插件窗（实底），系统按钮右上占 **140px trail**；环境 pill 不进该区 |
| 字体 | `--font-ui` SF/PingFang；等宽 12px | Segoe UI Variable / **YaHei UI**；中文字宽更宽 → 所有输入/表格标签 `nowrap + ellipsis` |
| 字号/行高 | 11/12/13px；行高 16/17/19px 固定 px | 同左；CJK 禁用 500 合成，`--weight-emphasis:600` |
| 快捷键文案 | `⌘S 保存` | `Ctrl+S 保存`（`.win-kbd` 显隐） |
| 滚动条 | `--scrollbar-gutter:0` | `--scrollbar-gutter:12px`（stable） |

### 2.4 「GPUI 完整能力」vs「当前 TSX 降级现状」（实现映射记录）

| 能力项 | GPUI 完整能力（设计稿按此出） | 当前 TSX 实际能力 | 实现状态 |
|---|---|---|---|
| 环境列表 | 多环境，`environments` 表 | ❌ 无列表 | **未实现** |
| 环境切换 | `select_environment` + reload 输入 + notice | ❌ 固定 `envName=signal("staging")` | **未实现** |
| 新建/复制/删除环境 | `create/duplicate/delete_environment_async` | ❌ 无 | **未实现** |
| 导入/导出 JSON | `import/export_environments_json` | ❌ 无 | **未实现** |
| 环境名编辑 | `env_name_input` | ❌ 无（仅硬编码） | **未实现** |
| base_url 编辑 | `env_base_url_input`（独立字段） | ⚠️ 仅作为 `vars` 里的 `base_url` 变量 | **部分/语义不同** |
| 变量编辑 | `environment_variables`（含 `enabled`） | ✅ `vars` 表 + script tab 编辑 key/value | 已实现（无启用勾选 UI） |
| 变量启用勾选 | `enabled` 字段 | ⚠️ 数据模型有 `enabled`，UI 未暴露勾选 | **部分** |
| 请求头编辑 | `environment_headers`（含 `enabled`） | ❌ 无独立环境请求头 UI | **未实现** |
| 保存/重置 | `save/reset_environment_changes` + notice | ⚠️ 自动保存（`save()`），无显式保存/重置 | 部分 |
| 状态栏反馈 | notice 多状态 | ⚠️ 仅「环境 staging · N 个变量 · 自动保存」 | 部分 |

> **P02-2 标注偏差（必改）**：`02-feature-audit.md:147` 将「环境/变量切换」标为 ✅（来源 GPUI+代码）。实际上 TSX 只实现了**单环境 + 变量编辑**，无环境列表/切换/base_url 独立字段/请求头/CRUD。建议改标为 **⚠️ 部分（GPUI 完整，TSX 降级为单环境 + 变量）**，并在实现映射记录中保留上表"未实现"项。

### 2.5 与「只收纳不删除」纪律的衔接

- 环境管理是**新增**图卡，不删除 05 现有任何元素（标题栏 pill、状态栏文字、脚本/变量 tab 全部保留）。
- TSX 现有「变量」编辑 tab 继续保留；新界面只是把变量编辑**收纳**到环境管理面板，两处入口并存，避免功能丢失。

---

## 3. 远程连接 Tab 去除规格

### 3.1 删除范围（精确到行）

```html
<!-- 03-ui-design.html L875–877：整段第二行连接标签条，删除 -->
<div style="display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid var(--line);font-size:11px">
  <span class="pill acc">● prod-web-01</span><span class="pill">● prod-db-01</span><span class="ghost">本地 shell</span><span style="margin-left:auto" class="btn-txt">+ 新建连接</span>
</div>
```

- 删除 **L875（div 开）+ L876（内容）+ L877（div 闭）** 共 3 行。
- **不删** L871–874 标题栏、L878–905 三栏主体、L906 状态栏。
- **不碰** API 调试器参数/请求头等 tab（L747、L756）——本需求仅限远程管理窗口第二行连接标签条。

### 3.2 删除后三栏保持完整

| 栏 | 位置 | 状态 |
|---|---|---|
| 左·分组列表 | L879–886 `.rail` 180px | ✅ 独立兄弟节点，不受影响 |
| 中·终端 | L887–895 | ✅ 独立兄弟节点，不受影响 |
| 右·SFTP | L896–904 320px | ✅ 独立兄弟节点，不受影响（04 报告 P0-11 的挤压修复仍需另做） |

> 删除后 `.body3`（L878）直接跟在 `.titlebar`（L871–874）之后，视觉上更紧凑；无需改 `grid-template-columns`。

### 3.3 「+ 新建连接」入口迁移（只收纳不删除）

| 方案 | 位置 | 评价 |
|---|---|---|
| **推荐：迁至标题栏** | L872 `tb-title` 与 `tb-spacer` 之后加 `<span class="btn-txt">＋ 新建连接</span>`，与 `● 已连接 24ms` 同排 | 与 API 调试器标题栏放 envPill 的习惯一致；入口常驻可见 |
| 备选：状态栏 | L906 `.sb-r` 内把快捷键提示改成可点击 `[＋ 新建连接] ⌘O / Ctrl+O` | 入口与快捷键合并，但状态栏 26px 高，点击靶偏小 |

- 两处都保留入口亦可（标题栏按钮 + 状态栏快捷提示），符合"只收纳不删除"。
- 无障碍：迁移后的按钮保留可聚焦、可键盘触发；`aria-label="新建连接"`。

### 3.4 状态栏快捷键文案同步

- L906 原文：`24ms · cha cha20 · <span class="mac-kbd">⌘O</span><span class="win-kbd">Ctrl+O</span> 新连接`
- 连接 tab 删除后，快捷键提示**语义仍成立**（新建连接入口移到标题栏/状态栏），建议保留双平台文案并在"新连接"前加可点击入口标记；若入口只在标题栏，则状态栏文案微调为 `⌘O/Ctrl+O 新建连接`，不再带 tab 语境。

---

## 4. 给 frontend 的修复优先级清单（可勾选）

### 🔴 P0 · 重叠/错位（先修，用户直接可见）

- [ ] **P0-1** 追加 §1.3① 组件级显隐规则：macOS 隐藏 `winbtns`、Windows 强制 `display:flex;width:138px`
- [ ] **P0-2** 复核 Windows `winbtns` 宽度从 46px → 138px，三按钮 `— □ ✕` 并排
- [ ] **P0-3** 复核 macOS 右上 `⊖ staging ✕` 重叠消失，pill 右缘距边 16px
- [ ] **P0-4** 按 §1.3② 固化标题栏 flex 三段式，`tb-title` ellipsis、pill 不进 140px 区
- [ ] **P0-5** 按 §1.3③ 给复合 envPill 加 `inline-flex + gap + env-name ellipsis`，文字与 ✕/⌄ 不再重叠

### 🟠 P1 · 新增界面/结构删除

- [ ] **P1-1** 新增图卡 **05b「API 调试器 · 环境管理」**，按 §2.2 线框实现（先出 GPUI 完整能力结构）
- [ ] **P1-2** 将实现映射表"未实现"项登记到实现记录；`02-feature-audit.md:147` 的 P02-2 改标 ⚠️ 部分
- [ ] **P1-3** 删除远程管理 L875–877 连接标签条（仅此 3 行）
- [ ] **P1-4** 按 §3.3 把「+ 新建连接」迁到标题栏（或状态栏），入口不丢
- [ ] **P1-5** 按 §3.4 同步状态栏快捷键文案（⌘O / Ctrl+O）

### 🟡 P2 · 细节/无障碍

- [ ] **P2-1** 环境管理左栏/右栏所有标签 `nowrap + ellipsis`，防 YaHei 字宽挤压
- [ ] **P2-2** 环境切换、启用勾选、保存/删除补 ARIA 与键盘操作；notice 用 `aria-live`
- [ ] **P2-3** 删除环境、导入 JSON 加二次确认（防错/可逆）
- [ ] **P2-4** 窄面板（<900px）环境管理容器响应策略：左栏折叠为下拉，右栏单列
- [ ] **P2-5** 重导截图后逐张目视复核，不依赖探测数字（04 报告 §5 误报教训）

---

## 5. 回归检查点

| # | 检查项 | 方法 | 通过标准 |
|---|---|---|---|
| R1 | 双平台显隐互斥 | 切 `data-platform`，截图对比 | mac 无 winbtns、有交通灯；win 有 3 按钮、无交通灯 |
| R2 | Windows 按钮区宽度 | 量 `.winbtns` 宽 | 恒 138px（3×46），非 46px |
| R3 | pill 不越界 | 量 envPill 右缘与窗口右边距离 | mac 16px；win ≥140px，与 winbtns 无交叠 |
| R4 | pill 内部不重叠 | 目视 + 长环境名测试 | 文字与 ✕/⌄ 分离；超长名 ellipsis 不溢出 |
| R5 | Windows YaHei 字宽 | win 字体下看环境管理/标题栏 | 无竖排、无截断（nowrap+ellipsis 生效） |
| R6 | 窄面板 | 窗口宽 800/900px | 标题不挤压 pill；环境管理左栏折叠可用 |
| R7 | 环境管理闭环 | 新建→切换→改变量→保存→关闭→回 05 | notice 正确，pill & 状态栏同步 |
| R8 | 功能未丢 | 对照 05b 与 TSX | 「变量」编辑入口仍在；只收纳未删除 |
| R9 | 远程表单栏完整 | 删除 L875–877 后目视 07 | 左列表+中终端+右 SFTP 三栏均在，无塌陷 |
| R10 | 快捷键双文案 | 切平台看状态栏 | mac `⌘O` / win `Ctrl+O` 正确显隐 |
| R11 | 无回归 | 全 28 图重导目视 | 不引入 04 报告已修项的新竖排/重叠 |
| R12 | 无障碍 | Tab 键遍历 + 读屏抽查 | 焦点顺序合理、notice 播报、按钮可激活 |

---

> 交付说明：本文件为**走查定规格**，不含 HTML/CSS 改动与图片重导。Phase B 按 §4 清单执行；验收按 §5 回归点逐项打勾。
