# Qingqi 青柒

轻量级桌面工具集：一个常驻启动器（uTools 形态）、13 个插件、一套宿主 API 能力层。
界面用 TSX 写在 Native Shell（NSH）上，重活由 Rust nshm crate 与原生系统 API 承担。

## 快速开始

```bash
nsh run        # 开发运行（根目录即可，TSX 热更新）
nsh check      # 类型检查 + Rust crate
nsh test       # headless 端到端测试
nsh build      # 打包
```

根目录的 `nsh.json` 把入口指向 `nsh-app/App.tsx`，所以上面四条命令在仓库根目录直接可用；
也可以在 `nsh-app/` 目录里执行同样的命令。

需要 NSH CLI v0.8.1+ 与 Rust 1.97+（安装见 https://nsh.dev/docs/installation ）。

## 架构

四层（详见 `docs/plugin-platform.md`）：

| 层 | 位置 | 职责 |
|---|---|---|
| 基座 | `nsh-app/App.tsx`、`src/host/`、`src/core/` | 启动器窗口、内联画布、命令目录、剪贴板监听、偏好与托盘 |
| 宿主 API | `nsh-app/src/sdk/` | `definePlugin` 契约与 `qingqi.*` 能力（fs/store/db/clipboard/download/display/remote/…） |
| 引擎 | `nsh-app/src/core/engines.ts`、`ext/qingqi-native` | 下载、远端会话、显示器模式、系统代理；抓包、图片、二维码、JSON、SQLite |
| 插件 | `nsh-app/plugins/<id>/`、`src/builtin/` | 10 个动态插件 + 4 个内置插件 |

插件源码目录与 `.nshpkg` 一一对应：`plugins/<id>/index.tsx` 只写生命周期与 `definePlugin({...})`，
`manifest.ts` 是清单/features 的单一来源（由 `scripts/gen-manifests.py` 生成），
`view.tsx` 是界面，`nsh.json` 声明包元数据。对外的 SDK 入口在 `packages/sdk/`（`@qingqi/sdk`）。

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
| `Qingqi-<版本>-<平台>.zip` | 宿主安装包，只内置剪贴板 / 设置 / 关于 / 托盘 / 插件工作台 |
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
python3 scripts/build-probe.py                       # 探针包（2.7 MB，不随仓库提交）
cd nsh-app && nsh test Bridge.test.tsx --target macos
```

```bash
python3 scripts/gen-registry.py --release     # 发布版：宿主不内置任何官方插件
python3 scripts/build-plugins.py              # 插件包 + plugins.json → dist/plugins/
```

## 插件

| 插件 | 形态 | 真实能力 |
|---|---|---|
| 启动器 | 主窗口 | 统一评分搜索（关键词 + 意图 + 使用频率）、内联画布、`⌥↵` 分离；应用索引与排序逻辑与 GPUI 版逐条一致（见 `docs/gpui-parity.md` 5d） |
| 剪贴板历史 | 窗口 | SQLite 存文本、图片落盘、7 类筛选、置顶与回写 |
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
│   ├── plugins/<id>/           11 个动态插件（index + manifest + view + nsh.json）
│   ├── plugins/manifests.ts    元数据汇总（生成物，注册阶段只读）
│   └── ext/qingqi-native/      Rust nshm：json / qr / image / net / capture / db / display / host
│       └── src/apps/           软件索引：apps.rs（扫描/缓存/别名）+ icons.rs（图标导出）+ localized.rs（中文本地化名）
├── packages/sdk/               @qingqi/sdk 对外入口（apiVersion 1.0）
├── scripts/gen-manifests.py    从插件入口抽取 manifest / features
├── docs/                       架构、插件 API、开发指南、设计稿
└── archive/gpui/               GPUI 0.9.x 旧实现（只作对照，不参与构建）
```

## 平台

macOS 为主（显示器模式、系统代理、SSH、托盘都走系统 API）。NSH 本身支持 Linux / Windows，
但显示器模式与系统代理目前只有 macOS 实现，其它平台会如实降级并提示，而不是假装成功。

## 许可

MIT。
