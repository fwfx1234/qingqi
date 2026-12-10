# 04 · 全界面排版质量走查（Phase 2）

> 状态：Phase 2 走查交付物 · 供 Phase 3（frontend-engineer）直接执行
> 走查对象：`03-ui-design.html` 实渲导出的 28 张截图 `images/audit/mock-01.png … mock-28.png`（2x）+ `audit-report.json`
> 判定依据：逐张目视（ViewImage）+ 溢出探测交叉校验；**不把探测数字直接当结论**
> 契约：`01-visual-system.md`（字号 11/12/13/15/20，行高 16/17/19/22/28）
> 本次只做质量走查与修复建议，**不改 HTML/CSS、不重导图片**

---

## 0. 30 秒摘要

| 项 | 结论 |
|---|---|
| 走查规模 | 28 张界面逐张目视 + 探测数据复核 |
| 判定 | **✅ 正常 19 张 / ⚠️ 有问题 9 张** |
| P0（竖排 / 严重挤压遮挡） | **6 张**：mock-03、05、06、08、10、26 |
| P1（换行错位 / 溢出） | **1 张**：mock-14 |
| P2（轻微挤压） | **2 张**：mock-13、25 |
| 用户截图对应 | 用户反馈的 5 个现象**全部命中 mock-03（设计稿 fig.19 启动器·三态）**，已逐条给出确切修复 |
| **第一根因** | `.figs` 网格把每个 `.mock` 压到 **561px**（内含 `.mockstage` 26px padding → 可用仅约 **509px**），而启动器设计宽 820px、三栏插件窗需 900–1000px+、三态稿更是 `repeat(3,1fr)` 硬塞进 509px（每栏仅约 **161px**） |
| **第二根因** | 关键文本元素缺 `white-space:nowrap` 与 `flex:0 0 auto`：`.pill`/`.lc-input .kw`/`.lc-input .cnt`/`.tabs span`/`.btn`/`.lc-row .ss` |
| **第三根因** | 字号阶梯不合规：出现 10 / 10.5 / 11.5 / 14 / 19px 等非阶梯值，且行高未写固定 px |
| 探测数据提示 | JSON 的 `issueCount` 含**系统性误报**（标题栏窗口按钮 `— □ ✕` 等），实际缺陷数远小于探测数，详见 §5 |

---

## 1. 编号对照表（重要：截图序号 ≠ 设计稿图号）

`audit-report.json` 与 `mock-NN.png` 按 **DOM 出现顺序**编号；设计稿里的 figcaption 号是另一套。交付修复时按此表定位。

| 截图 | 设计稿图号 · 名称 | 截图 | 设计稿图号 · 名称 |
|---|---|---|---|
| mock-01 | 03 启动器·搜索 | mock-15 | 11 图片压缩 |
| mock-02 | 04 启动器·内联画布 | mock-16 | 12 二维码·生成 |
| **mock-03** | **19 启动器·三态** ⭐用户反馈 | mock-17 | 23 二维码·识别态 |
| mock-04 | 30 命令面板 | mock-18 | 14 系统设置 |
| mock-05 | 05 API 调试器 | mock-19 | 17 外接屏优化 |
| mock-06 | 06 HTTP 抓包 | mock-20 | 18 关于 |
| mock-07 | 24 抓包·树形视图 | mock-21 | 15 轻量插件·五卡 |
| mock-08 | 07 远程管理 | mock-22 | 28 插件工作台 |
| mock-09 | 21 SSH·新建连接 | mock-23 | 29 Windows 托盘 pill |
| mock-10 | 08 剪贴板 | mock-24 | 20 托盘设置层 |
| mock-11 | 08b 剪贴板·设置层 | mock-25 | 22 API·cURL 导入 |
| mock-12 | 09 下载管理器 | mock-26 | 25 确认对话框 |
| mock-13 | 09b 下载·设置层 | mock-27 | 26 通用三态 |
| mock-14 | 10 快速启动 | mock-28 | 27 深色模式 |

---

## 2. 走查结论总表（28 张逐张判定）

严重度：P0 严重竖排/遮挡 · P1 换行错位/溢出 · P2 轻微 · — 无

| 截图 | 界面 | 判定 | 问题数 | 严重度 | 一句话结论 |
|---|---|---|---|---|---|
| mock-01 | 启动器·搜索 | ✅ | 0 | — | 8 行等高，标题/副标题/状态栏均未换行，正常 |
| mock-02 | 启动器·内联画布 | ✅ | 0 | — | 格式化区/结构树均正常 |
| **mock-03** | **启动器·三态** | **⚠️** | **8** | **P0** | 三栏被压至约 161px，标题断行、`抓包`/`0 个结果`/`常用`竖排、`复制详情`被裁切 |
| mock-04 | 命令面板 | ✅ | 0 | — | 正常 |
| mock-05 | API 调试器 | ⚠️ | 10 | P0 | 参数/响应/耗时等 7 个 tab 竖排，URL 与响应头断行 |
| mock-06 | HTTP 抓包 | ⚠️ | 7 | P0 | 筛选 chip 数字全断行，`清空`竖排 |
| mock-07 | 抓包·树形视图 | ✅ | 0 | — | 紧凑列表但无换行/遮挡，正常 |
| mock-08 | 远程管理 | ⚠️ | 2 | P0 | SFTP 文件区文本挤压重叠（de/de/de + 文件名连写） |
| mock-09 | SSH·新建连接 | ✅ | 0 | — | 460 宽弹层，表单正常 |
| mock-10 | 剪贴板 | ⚠️ | 3 | P0 | `复制回剪贴板`断 2 行、`粘贴到前台`断 3 行 |
| mock-11 | 剪贴板·设置层 | ✅ | 0 | — | 输入框内提示单行，正常 |
| mock-12 | 下载管理器 | ✅ | 0 | — | 正常 |
| mock-13 | 下载·设置层 | ✅* | 1 | P2 | 全局请求头等宽文本挤压换行（轻微） |
| mock-14 | 快速启动 | ⚠️ | 2 | P1 | 动作表格横向溢出，`启动器可见开关`断行 |
| mock-15 | 图片压缩 | ✅ | 0 | — | 正常 |
| mock-16 | 二维码·生成 | ✅* | 0 | — | 辅助说明 2 行属预期，正常 |
| mock-17 | 二维码·识别态 | ✅ | 0 | — | 正常 |
| mock-18 | 系统设置 | ✅* | 0 | — | dangerbar 2 行属预期，正常 |
| mock-19 | 外接屏优化 | ✅* | 0 | — | 显示器信息紧凑但可读，正常 |
| mock-20 | 关于 | ✅ | 0 | — | 正常 |
| mock-21 | 轻量插件·五卡 | ✅ | 0 | — | 正常 |
| mock-22 | 插件工作台 | ✅ | 0 | — | 1148px 宽舞台，文本正常 |
| mock-23 | Windows 托盘 pill | ✅ | 0 | — | 正常 |
| mock-24 | 托盘设置层 | ✅ | 0 | — | 正常 |
| mock-25 | API·cURL 导入 | ✅* | 1 | P2 | 解析结果行标签挤压连写（轻微） |
| mock-26 | 确认对话框 | ⚠️ | 2 | P0 | `停止拦截`/`继续发送`按钮文字竖排 |
| mock-27 | 通用三态 | ✅* | 0 | — | 错误文案 3 行属预期，正常 |
| mock-28 | 深色模式 | ✅* | 0 | — | token 说明 2 行属预期，正常 |

> `✅*` 表示视觉上可接受、探测报了 `tallText` 但属**合法换行/按钮高度**，不计缺陷（见 §5）。

**统计：✅ 19 张 · ⚠️ 9 张（P0=6 / P1=1 / P2=2）· 真实缺陷合计约 36 处**

---

## 3. 根因归类（先定性，再开药方）

| 分类 | 说明 | 证据 | 影响界面 |
|---|---|---|---|
| **A. 容器宽度不足（主因）** | `.figs{grid-template-columns:repeat(auto-fill,minmax(560px,1fr))}` + `.mockstage{padding:26px}` → 每个 mock 仅 561px、内容可用约 509px；而 `.launcher{max-width:820px}`、三栏窗需 900–1000px+ | 28 张中 27 张 `size=561x…`；`mock-22` 因舞台 1148px 反而无文字竖排 | 全部问题界面 |
| **B. 三态专用：grid 硬塞三栏** | `mock-03` HTML 内联 `grid-template-columns:repeat(3,1fr)`，509px 分 3 栏 → 每栏约 **161px** | 03 HTML L584；截图"抓包"二字竖排 | mock-03 |
| **C. 缺 `white-space:nowrap`** | 短标签在窄容器里逐字折行，形成竖排 | `.pill`/`.lc-input .kw`/`.cnt`/`.tabs span`/`.btn`/`.lc-row .ss` 均无 nowrap | 03/05/06/10/26 |
| **D. 缺 `flex:0 0 auto`（收缩）** | flex 子项被压缩到内容宽以下；`.rt`/`.acts`/chip 无 `flex-shrink:0`，`.kw` 无 `min-width:0` | `.pill` sw=0 cw=0；`.acts` sw=220 cw=94 overflowX | 03/05/06/10/26 |
| **E. 字号/行高不合规** | 出现 10 / 10.5 / 11.5 / 14 / 19px 非阶梯值；行高普遍继承 body 19px，未按字号固定 px | 见 §6 | 全局（P2） |
| **F. 真实溢出/遮挡** | 内容宽 > 容器宽被 `overflow:hidden` 裁切，或相邻文本行重叠 | mock-03 `.acts`、mock-08 SFTP 列表、mock-14 `mini-table` | 03/08/14 |

---

## 4. 问题清单（逐条，可定位可修复）

### 4.1 P0 — 严重竖排 / 遮挡

| # | 界面 | 元素文字 | 现象 | 根因判断 | 修复建议（CSS） |
|---|---|---|---|---|---|
| P0-1 | mock-03 (fig.19) | `输入命令或搜索` | 标题断成「输入命令或搜 / 索」 | B + C：三态栏仅约 161px，`.kw` 无 nowrap | `.lc-input .kw{white-space:nowrap;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}` + 三态容器加宽（见 §4.4） |
| P0-2 | mock-03 | `抓包` | 二字竖排（抓/包） | B + C | 同上；并给 `.lc-input .q,.lc-input .caret{flex:0 0 auto}` |
| P0-3 | mock-03 | `0 个结果` / `执行失败` | 右侧状态竖排成「个/结/果」「执行失/败」 | C + D：`.cnt` 无 nowrap、被 flex 压缩 | `.lc-input .cnt{white-space:nowrap;flex:0 0 auto}` |
| P0-4 | mock-03 | `常用` 徽章 | 竖排成「常/用」（探测 sw=0 cw=0） | C + D：`.pill` 无 nowrap，`.rt` 无 `flex-shrink:0` | `.pill{white-space:nowrap;flex:0 0 auto}`；`.lc-row .rt{flex:0 0 auto;white-space:nowrap}`；`.lc-row>div:not(.rt){min-width:0}` |
| P0-5 | mock-03 | `复制详情` | 按钮文字溢出被裁切（`.acts` sw=220 cw=94 overflowX） | F + D：flex 子项不换行、容器超窄 | `.err-card .acts{flex-wrap:wrap;gap:6px 12px}`；`.err-card .acts span{flex:0 0 auto}`（L253 已有 nowrap，缺 wrap）；并把错误卡置于 ≥480px 容器 |
| P0-6 | mock-03 | `格式化 / 校验 / 查询`、`刚刚 · 文本 14 字`、`代理抓包 · HTTPS MITM` | 副标题断 2–3 行 | B + C：`.ss` 无 nowrap | `.lc-row .ss{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}` |
| P0-7 | mock-05 (fig.05) | `参数/请求头/请求体/鉴权/脚本/响应/耗时` | 7 个 tab 全部竖排二字 | C + D：`.tabs span` 无 nowrap 且被压 | `.tabs span,.tabs .active{white-space:nowrap;flex:0 0 auto}`；`.tabs{gap:12px;overflow-x:auto}`（当前 gap:18px 太宽） |
| P0-8 | mock-05 | `https://api.staging.shop.com/v1?...`、`200 OK · 142ms · 2.4 KB` | 断行/溢出（body3 sw620 cw505） | A + F：三栏内容区少于 900px | 三栏 `.body3` 需 ≥ 900px（见 §4.4）；URL 用 `.code{white-space:nowrap;overflow:auto}`（L289 已是 pre，需外层给宽度） |
| P0-9 | mock-06 (fig.06) | `全部/XHR/文档/媒体/状态` + 数字 | chip 数字全掉到第 2 行 | C + D：筛选 chip 被压 | 筛选 chip `display:inline-flex;flex:0 0 auto;white-space:nowrap`；给 `.filters{flex-wrap:wrap}` |
| P0-10 | mock-06 | `清空` | 竖排「清/空」 | C：`.btn-txt` 无 nowrap | `.btn-txt{white-space:nowrap;flex:0 0 auto}`（L259） |
| P0-11 | mock-08 (fig.07) | SFTP 文件列表 `de… / logs/releases/…` | 文本挤压重叠、文件名连写 | A + F：右栏内容区过窄 | 三栏改 ≥900px 或 `min-width`；`.mini-table{table-layout:fixed}` + `td{word-break:break-all}`，禁止内容互相覆盖 |
| P0-12 | mock-10 (fig.08) | `复制回剪贴板` / `粘贴到前台` | 分别断 2 行、3 行 | C + D：`.btn` 无 nowrap，被 flex 压成两/三字宽 | `.btn{white-space:nowrap;flex:0 0 auto}`（L256）；双栏右栏给 `min-width:0` 并让按钮组 `flex-wrap:wrap` |
| P0-13 | mock-26 (fig.25) | `停止拦截` / `继续发送` | 按钮文字竖排 | C + D：`.btn` 无 nowrap | 同上；`.dlg-foot .btn{flex:0 0 auto;white-space:nowrap}`（L317） |

### 4.2 P1 — 换行错位 / 溢出

| # | 界面 | 元素文字 | 现象 | 根因判断 | 修复建议（CSS） |
|---|---|---|---|---|---|
| P1-1 | mock-14 (fig.10) | `动作关键词命令启动器可见…`（mini-table） | 横向溢出（sw486 cw477 overflowX），末字被切 | A + F | 舞台加宽或 `.mini-table{table-layout:fixed}` + `td{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}` |
| P1-2 | mock-14 | `启动器可见开关` | 断 2 行「启动器可见 / 开关」 | C：`.ghost` 无 nowrap | `.ghost{white-space:nowrap;flex:0 0 auto}`（L240）；若需保留在该行，父级 `gap` 减小 |

### 4.3 P2 — 轻微挤压

| # | 界面 | 元素文字 | 现象 | 根因判断 | 修复建议 |
|---|---|---|---|---|---|
| P2-1 | mock-13 (fig.09b) | `User-AgentMozilla/5.0…`、`Refererhttps://…` | 等宽文本挤压断行 | A + E：`.mono` 11px 且外层窄 | 舞台加宽；按契约 `.mono/CODE` 用 **12px**（当前 11px），行高 17px |
| P2-2 | mock-25 (fig.22) | `方法URLHeadersPOSTapi.staging…` | 结果行标签连写无分隔 | C：标签缺间距 | 标签与值间加 `gap:8px` 或用 `<span class="pill">` 分隔，避免视觉粘连 |

---

## 4.4 全局布局修复策略（治本，一次解决 A/B 类根因）

> 触发条件：`.figs` 网格列宽 `minmax(560px,1fr)` 是**所有竖排问题的源头**。只加 `nowrap` 会让文字被 `ellipsis` 吞掉，仍丢信息；必须先把内容还原到设计宽度，再等比缩放展示。

**方案 A（推荐，保真设计稿）：固定设计宽 + `transform:scale()` 等比缩放**

```css
/* 1) 图卡舞台改为横向自适应，不再把内容压进 560px */
.figs{grid-template-columns:1fr}
.mockstage{padding:26px;overflow-x:auto}

/* 2) 每张图内层包一个定宽画布，按设计宽度渲染后整体缩小 */
.mock-canvas{
  width:var(--dw, 1000px);
  transform:scale(var(--s, 1));
  transform-origin:top left;
  height:calc(var(--dh, 600px) * var(--s, 1));
}
```

对应每张图在 HTML 上标注设计宽度（与 `01-visual-system.md §2` 对齐）：

| 界面类型 | `--dw` 设计宽 | 示例 `--s` |
|---|---|---|
| 启动器单态（03/04/30） | 820px | 0.62 → 508px |
| 启动器三态（fig.19） | **2484px**（3×820 + 2×12） | 0.20 → 497px |
| 三栏插件窗（05/06/07/08/14） | 1000px | 0.50 → 500px |
| 双栏/弹层（08/09b/10/22/25） | 900px | 0.55 → 495px |
| 设置层（08b/09b/20/27） | 400–460px | 1.0 |

**三态专用改法**（`03-ui-design.html` L584 内联样式）：

```html
<!-- 原：repeat(3,1fr);width:100% → 每栏仅约161px -->
<div class="mock-canvas" style="--dw:2484px;--s:.2;--dh:340px">
  <div style="display:grid;grid-template-columns:repeat(3,820px);gap:12px;width:2484px">
    …三个 .launcher…
  </div>
</div>
```

**方案 B（最简，牺牲单屏并排）：** 仅把 `.figs` 改成单列、`.mockstage` 允许横向滚动，让每个 mock 用 `min-width` 撑到设计宽。适合快速验收，但页面变很长。

**方案 C（不推荐，单点打补丁）：** 只加 `nowrap`，短标签不再竖排但被 `ellipsis` 截断（如"复制详情"→"复制…"），信息丢失。

---

## 5. 探测数据（`audit-report.json`）误报说明

探测脚本的 `tallText` 判据导致 `issueCount` 虚高，修复时**不要照单全改**：

| 误报模式 | 典型数据 | 真相 | 处理 |
|---|---|---|---|
| 标题栏窗口按钮 `— □ ✕` | `sw=46 cw=46 h=44 fs=12`，出现在 03/05/06/07/08/10/12/14/15/16/17/18/19/22 等 | 46×44 的系统按钮内居中单字符，`sw=cw` 无溢出，是**合法控件** | ❌ 不作为缺陷 |
| 图标字形 `▧`、`○` | mock-17 `div "" txt="▧" h=40` | 图标占位，非文字 | ❌ 不作为缺陷 |
| 合法 2 行文案 | `.ghost`/`.dangerbar`/`.warnbar`/`.dlg-b`，h=38/54/57 | 容器够宽，2–3 行是预期排版 | ❌ 不作为缺陷 |
| 输入框/文本域高度 | `.field` h=32/46/78 | 控件高度，非文字折行 | ❌ 不作为缺陷 |

**真实缺陷的判据**：`h ≥ 2 × 行高` **且** `sw==cw`（非溢出型）→ 文字折行；或 `sw > cw && overflowX=true` → 被裁切；或短标签（≤4 字）`h ≈ 字数 × 行高` → 竖排。按此判据从 28 张中筛出 §2 的 9 张、约 36 处缺陷。

---

## 6. 文字尺寸走查（对照 01 视觉契约）

契约阶梯：**11 / 12 / 13 / 15 / 20**，行高固定 **16 / 17 / 19 / 22 / 28**。

### 6.1 字号偏离阶梯（全局 P2）

| 位置（CSS 行） | 当前值 | 契约值 | 说明 |
|---|---|---|---|
| `.lc-input .kw` L216 | **19px** | 20px / 28px | 启动器主输入，非阶梯 |
| `.lc-row .tt` L228 / `.lc-empty .t` L245 | **14px** | 13px（副标题）或 15px/22px（标题） | 非阶梯 |
| `.pill` L271 | **10px** | 11px / 16px | 低于下限，`常用`等徽章最小字号 |
| `.lc-input .badge` L219 / `.esc` L221 / `kbd` L239 / `.lc-row .kind` L231 | **10px** | 11px / 16px | 低于下限 |
| `.mini-table th` L293 / `.sec-label` L275 | **10px** | 11px / 16px | 低于下限 |
| `.statusbar` L197 / `.row .m` L287 / `.mini-table td.code` L297 | **10.5px** | 11px | 非阶梯 |
| `.lc-empty .s/.web` L246–247 / `.warnbar` L300 / `.dangerbar` L301 / `.form-row` L309 | **11.5px** | 12px / 17px | 非阶梯 |
| `.code` L289 / `.mono` L86 | **11px** | 12px / 17px（CODE） | 契约 §2 明确 CODE 12px |
| `.tag` L148 / `.nav .badge-new` L119 | 9.5 / 9px | ≥11px | 文档角标，界面稿内不出现即可 |

### 6.2 行高错乱

- `body{line-height:19px}` 全局继承，导致 10/11px 小字行高也是 19px → 探测里 `h=38` 的二行小字视觉松散，且与契约"11→16、12→17"不符。
- 仅 `.btn`(18px)、`.dlg-b`(19px)、`.code`(19px) 显式写了行高；其余全部缺失。
- **修复**：按阶梯为每个字号绑定固定 px 行高变量：
  ```css
  --lh-11:16px; --lh-12:17px; --lh-13:19px; --lh-15:22px; --lh-20:28px;
  .fs-11{font-size:11px;line-height:var(--lh-11)} /* 依此类推 */
  ```
- 注：探测里 `h=44/46/48` 的按钮/标签多数是**控件高度**而非行高问题，勿按字号阶梯硬改按钮高度。

### 6.3 字号本身是否被"缩小"

未发现正文被异常缩小（探测 `fs` 多为 10–13，与阶梯同量级）。真正问题是**大量取了下限 10px 与中间值 11.5px**，在 Windows YaHei ClearType 下会更难读（呼应 `01 §1.3` 的 `ink_tertiary` 3.19:1 风险）。建议全部归到阶梯值，关键值用 `ink_secondary`。

---

## 7. 用户截图 5 个现象 · 专项对照（mock-03 / fig.19）

用户截图与 `mock-03.png` 实渲完全一致，5 个现象逐条闭环：

| 用户现象 | 截图/探测证据 | 直接根因 | 确切修复（按顺序执行） |
|---|---|---|---|
| ①「输入命令或搜索」被挤成两行 | 截图见「输入命令或搜 / 索」；`.kw ghost` 13px | 三态每栏约 161px（B）+ `.kw` 无 nowrap（C） | 1) 按 §4.4 把三态画布设为 2484px 定宽再 scale；2) `.lc-input .kw{white-space:nowrap;flex:1 1 auto;min-width:0;text-overflow:ellipsis;overflow:hidden}` |
| ②「抓包」二字竖排 | 截图见「抓 / 包」上下排列 | 同①，`.kw` 被压到单字宽 | 同①；另 `.lc-input .q,.lc-input .caret{flex:0 0 auto}` 防止图标抢占；字号 `.kw` 由 19px 归 20px |
| ③「常用」徽章竖排成「常/用」 | 探测 `pill 常用 sw=0 cw=0 h=36 fs=10 tallText` | `.pill` 无 nowrap（C）+ `.rt` 被 flex 压缩（D） | `.pill{white-space:nowrap;flex:0 0 auto;font-size:11px;line-height:16px}`；`.lc-row .rt{flex:0 0 auto;white-space:nowrap}`；`.lc-row>div:not(.rt){min-width:0}` |
| ④「复制详情」文字溢出被裁切 | 探测 `.acts sw=220 cw=94 overflowX=true`；截图见「复制详…」被切 | `.acts` 不换行 + 错误卡过窄（F+D） | `.err-card .acts{flex-wrap:wrap;gap:6px 12px}`；`.err-card .acts span{flex:0 0 auto}`；错误卡所在栏 ≥480px（靠加宽画布实现） |
| ⑤「刚刚·文本 14 字」副标题断行 | 截图见「刚刚 · 文本 / 14 字」；`.ss h=38` | `.ss` 无 nowrap（C） | `.lc-row .ss{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`；同时给「格式化/校验/查询」「代理抓包·HTTPS MITM」同样修复（同一选择器） |

> 附：同一张图里的「0 个结果」「执行失败」竖排属 P0-3，用 `.lc-input .cnt{white-space:nowrap;flex:0 0 auto}` 一并解决；底部「错误就地展开，列表与其他条目保留」2 行在加宽后自然恢复单行。

---

## 8. 给 frontend-engineer 的修复优先级清单（可直接执行）

### 🔴 P0 — 先修（竖排 / 严重遮挡，共 6 张 13 处）

1. **全局先做**：§4.4 方案 A 落地——`.figs` 改单列、`.mock-canvas` 定宽 + `scale`，按界面类型标注 `--dw/--s/--dh`。**这一步不做，后面 nowrap 只能治标。**
2. **mock-03 三态**：三栏改 `repeat(3,820px)`、画布 2484px；补 `.kw/.pill/.cnt/.ss` 的 `nowrap` + `flex:0 0 auto`；`.acts{flex-wrap:wrap}`。（P0-1~6）
3. **mock-05**：`.tabs span{white-space:nowrap;flex:0 0 auto}`，`.tabs{gap:12px;overflow-x:auto}`，三栏窗 ≥900px。（P0-7~8）
4. **mock-06**：筛选 chip `inline-flex;flex:0 0 auto;nowrap` + `flex-wrap:wrap`；`.btn-txt{white-space:nowrap}`。（P0-9~10）
5. **mock-08**：右栏 ≥900px 或 `table-layout:fixed` + `td{word-break:break-all}`。（P0-11）
6. **mock-10 / mock-26**：`.btn{white-space:nowrap;flex:0 0 auto}`，按钮组 `flex-wrap:wrap`。（P0-12~13）

### 🟠 P1 — 次修（换行 / 溢出，1 张 2 处）

7. **mock-14**：`.mini-table{table-layout:fixed}` + `td{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`；`.ghost{white-space:nowrap;flex:0 0 auto}`。

### 🟡 P2 — 最后修（轻微 / 字号阶梯，2 张 + 全局）

8. **mock-13 / mock-25**：等宽文本按 §6 归阶梯、标签间加 `gap:8px`。
9. **全局字号归一化**：按 §6.1 把 10/10.5/11.5/14/19px 全部归到 11/12/13/15/20；按 §6.2 绑定固定 px 行高变量。
10. **不修项**：§5 列出的窗口按钮 `— □ ✕`、图标字形、合法多行文案、控件高度——探测误报，保持原样。

### 验收口径

- 28 张重导后逐张目视：任意元素**不得出现单字竖排**、`sw > cw` 裁切、文本互相覆盖。
- 三态稿「抓包 / 常用 / 复制详情 / 输入命令或搜索」恢复为**单行完整可读**。
- 字号抽样核对：`.pill=11px/16px`、`.kw=20px/28px`、`.btn=12px/17px`、`.code=12px/17px`。
- Windows 侧按 `01 §2` 再验一次：YaHei 字宽更大，需在同样 `--dw` 下确认无二次换行。

---

> 本文件是 Phase 2 的排版质量走查结论。修复由 Phase 3 消费；修复后如与设计契约冲突，先回 `01-visual-system.md` 修正契约，不要各自解释。
