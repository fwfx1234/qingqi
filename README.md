# QingQi

轻量级桌面工具集：一个常驻启动器（uTools 形态）、10 个可分发插件 + 5 个内置插件 + 1 个模板示例、一套宿主 API 能力层。
界面用 TSX 写在 Native Shell（NSH）上，重活由 Rust nshm crate 与原生系统 API 承担。

## 快速开始

```bash
npm run dev      # 自动生成 dev 插件清单并启动（等价于 cd nsh-app && nsh run，TSX 热更新）
npm run check    # 自动生成 dev 清单 + 类型检查 + Rust crate
npm run test     # 自动生成 dev 清单 + headless 端到端测试
npm run build    # 自动生成 release 清单并构建 bundle（JS + 字节码）

node scripts/gen-registry.mjs         # 手动切到发布态：只留内置插件（默认）
cd nsh-app && nsh package --target macos --app-version 0.9.2 --out ../dist/macos   # 可安装的 .app
```

`nsh-app/src/core/registry.generated.ts` 由 `scripts/gen-registry.mjs` 生成（dev / release 内容不同），
已加入 `.gitignore`，不要手改或提交；直接跑 `nsh` 命令前先执行对应的 npm 脚本。

`nsh-app/nsh.json` 是唯一清单；根目录的 `nsh.json` 由 `npm run manifest`
从它生成（只多一层 `nsh-app/` 路径前缀），所以 `nsh run` / `nsh check`
在仓库根和 `nsh-app/` 下都能用。改了 `nsh-app/nsh.json` 后记得执行
`npm run manifest`，CI 会用 `npm run manifest:check` 校验。

需要 NSH CLI v0.8.1+、Rust 1.97+ 与 Node.js 18+（安装见 https://nsh.dev/docs/installation ）。
`scripts/` 统一用 Node.js（`.mjs`，仅依赖内置模块），不需要 Python 或 shell。

> macOS 27 上 `nsh package` 需要关闭 runner profile 的 strip，否则 dyld 会拒收
> proc-macro dylib（`mis-aligned LINKEDIT string pool`）。仓库根 `.cargo/config.toml`
> 已配置好；背景与升级说明见 `docs/distribution.md` §8。

## 架构

四层（详见 `docs/plugin-platform.md`）：

| 层 | 位置 | 职责 |
|---|---|---|
| 基座 | `nsh-app/App.tsx`、`src/host/`、`src/core/` | 启动器窗口、内联画布、命令目录、剪贴板监听、偏好与托盘 |
| 宿主 API | `nsh-app/src/sdk/` | `definePlugin` 契约与 `qingqi.*` 能力（fs/store/db/clipboard/download/display/remote/…） |
| 引擎 | `nsh-app/src/core/engines.ts`、`ext/qingqi-core`（纯 Rust）、`ext/qingqi-native`（nsh 绑定） | 下载、远端会话、显示器模式、系统代理；抓包、图片、二维码、JSON、SQLite |
| 插件 | `nsh-app/plugins/<id>/`、`src/builtin/` | 10 个可分发插件 + 5 个内置插件 + 1 个模板示例 |

TSX 的分层与拆分约定（`view.tsx` / `model.ts` / `use-*.ts` / 面板组件，以及「什么时候该提取 model」）见
[`docs/frontend-architecture.md`](docs/frontend-architecture.md)。

插件源码目录与 `.nshpkg` 一一对应：`plugins/<id>/index.tsx` 只写生命周期与 `definePlugin({...})`，
`manifest.json` 是插件自带的清单/features 单一来源，`manifest.ts` 只做类型适配，
`view.tsx` 是界面，`nsh.json` 声明包元数据。对外的 SDK 契约在 `packages/sdk/`（`@qingqi/sdk`），
当前由 `nsh-app/src/sdk/` 转发实现。

**双加载器**（实测结论见 `docs/plugin-platform.md` 开头）：

- `BuildTimeLoader`（`src/core/registry.ts`）：JSX 插件随宿主构建，`nsh build --split` 下按需加载 chunk。
- `RuntimeLoader`（`src/core/loader.ts`）：template 插件用纯 `plugin.json`（JSON DSL）描述行为，
  放进 `<dataDir>/qingqi/plugins/<id>/` 后在「插件工作台」点重新加载即生效，**无需重编译**。
  启动器搜「插件工作台」即可加载 / 测试 / 打包 / 安装插件。

> nsh 0.8.1 的 `.nshpkg` 是**整包签名 + app 自更新**格式（NSHP），不是插件分发格式；
> 正式构建禁用 `eval` / `new Function`，所以运行期插件不能携带 JS 源码 —— 这是平台硬限制。

### 打包与分发（宿主只有内置剪贴板）

发布产物分两层，全部挂在 GitHub Release 上（设计见 `docs/distribution.md`）：

| 产物 | 内容 |
|---|---|
| `QingQi-<版本>-<平台>.zip` | 宿主安装包，只内置剪贴板 / 设置 / 关于 / 托盘 / 插件工作台 |
| `<插件 id>-<版本>.nshplug` | 单个插件（zip：`plugin.json` + `web/` 静态站点） |
| `plugins.json` | 插件索引（版本、大小、sha256），工作台「浏览 Release」直接读它 |

插件是**静态 web 包**：宿主用 `<WebView>` 把页面嵌进内联画布 / 独立窗口，页面通过
`window.nsh.postMessage` 调 `qingqi.*`，宿主执行后用 `evaluate` 回包。同一份 `view.tsx`
既随宿主编译（开发），也能用 `nsh package --target web` 打成可下载的插件包（`plugins/<id>/web.tsx`）。

两个容易踩的点（都已在代码里处理）：

- **通道在父窗口**：web 包的业务代码跑在同源 `about:blank` iframe 里，`window.nsh` 挂在父窗口上，
  所以 `src/sdk/web-bridge.ts` 沿 `self → parent → top` 找通道，并把 `__qingqiSettle` 同时挂到父窗口；
- **包内布局要对齐 `entry`**：`nsh package --out X` 会写进 `X/<appId>/`，打包脚本会压平，
  宿主侧 `Plugins::install` 还有一层 `hoist()` 兜底，缺入口直接拒装（不会留白屏插件）。

闭环由 `nsh-app/Bridge.test.tsx` 端到端验证（装真实 `.nshplug` → 页面调 `qingqi.app.info()` →
宿主回包 → 结果写剪贴板/文件，再从宿主侧断言）：

```bash
node scripts/build-plugins.mjs --probe                      # 探针包（2.7 MB，不随仓库提交）
cd nsh-app && nsh test Bridge.test.tsx --target macos
```

```bash
node scripts/gen-registry.mjs                   # 发布态：宿主不内置任何官方插件（默认）
node scripts/build-plugins.mjs                  # 插件包 + plugins.json → dist/plugins/
```

用户侧安装插件有三条路，全部在「插件工作台」里：填 `.nshplug` 路径或 `https://` 地址、
点「选择本地包」用系统选择器挑文件、点「浏览 Release」从 `plugins.json`
（默认 `https://github.com/fwfx1234/qingqi/releases/latest/download/plugins.json`，可改成自己的仓库）下载安装。
装完即出现在启动器，无需重启。

## 插件

| 插件 | 形态 | 真实能力 |
|---|---|---|
| 启动器 | 主窗口 | 统一评分搜索（关键词 + 意图 + 使用频率）、内联画布、`⌥↵` 分离；应用索引与插件命令共用一套评分轴 |
| 剪贴板历史 | 窗口 | SQLite 存文本、图片落盘、虚拟列表 + 滚动分页（每页 40 条）、筛选、置顶与回写 |
| JSON 解析 | 内联 | Rust `serde_json`：格式化 / 压缩 / 校验 / JSONPath |
| 二维码 | 内联 | Rust `qrcode` + Canvas 绘制，`rqrr` 本机识别 |
| 图片压缩 | 内联 | Rust `image` 真实解码重编码（PNG/JPEG/WebP） |
| 快速启动 | 窗口 | 真实 `spawn` / `run`，流式 stdout，可停止 |
| 下载管理 | 窗口 | `fetch` 流式落盘、进度事件、暂停/继续/删除 |
| API 调试器 | 窗口 | 真实 HTTP 请求，集合与环境变量持久化 |
| HTTP 抓包 | 窗口 | Rust 本地代理（127.0.0.1:8899），HTTPS 只记隧道 |
| 远程管理 | 窗口 | `ssh` 子进程终端 + SFTP 面板 |
| 外接屏优化 | 窗口 | CoreGraphics 真实模式表与切换，15 秒未确认自动回滚 |
| 防窥屏 | 窗口 | 全屏遮罩窗口（floating level），密码退出 |
| 系统设置 / 关于 / 托盘 / 模板示例 | 窗口 | 偏好、诊断、托盘菜单、低代码模板插件 |

## 目录结构

```
qingqi/
├── nsh-app/                    NSH 应用
│   ├── App.tsx                 主窗口 + 启动器 + 全局快捷键 + 托盘
│   ├── nsh.json                清单与 capabilities
│   ├── src/
│   │   ├── sdk/                插件契约：types / define / host-api
│   │   ├── core/               运行时、目录、排序、软件索引、SQLite、剪贴板、引擎、偏好
│   │   ├── host/               启动器、内联画布、插件窗口、模板渲染
│   │   ├── ui/                 设计令牌与共享控件
│   │   ├── builtin/            内置插件（剪贴板 / 设置 / 关于 / 托盘）
│   │   └── pages/              设置、关于、托盘设置的实现
│   ├── plugins/<id>/           11 个插件目录（10 个可分发 + 1 个模板示例）
│   └── ext/
│       ├── qingqi-core/        纯 Rust 能力内核：json / qr / image / net / capture / db / display / apps
│       └── qingqi-native/      nsh 绑定层：只做 #[module] 暴露与 DTO 转换
├── nsh.json                    由 nsh-app/nsh.json 生成的根清单（`npm run manifest`）
├── packages/sdk/               @qingqi/sdk 对外入口（apiVersion 1.0）
├── scripts/build-plugins.mjs   插件包 + plugins.json（`--probe` 生成 Bridge 夹具）
├── scripts/gen-registry.mjs    宿主内置插件清单
├── scripts/sync-manifest.mjs   根 nsh.json 同步 / 校验
└── docs/                       架构、插件 API、开发指南、设计稿
```

> 旧的桌面实现、对照表与设计审计中间版本已从当前树移除，只保留最终版设计稿；
> 需要历史版本时从 git 历史（最后一个包含它们的提交 `be3b2918`）取。

## 平台

macOS 为主（显示器模式、系统代理、SSH、托盘都走系统 API）。NSH 本身支持 Linux / Windows，
但显示器模式与系统代理目前只有 macOS 实现，其它平台会如实降级并提示，而不是假装成功。

## 许可

MIT。
