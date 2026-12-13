# QingQi

轻量级桌面工具集：一个快捷键唤出的常驻启动器、10 个可分发插件 + 5 个内置插件 + 1 个模板示例、一套宿主 API 能力层。
界面用 TSX 写在 Native Shell（NSH）上，重活由 Rust nshm crate 与原生系统 API 承担。

## 快速开始

```bash
npm run dev      # 自动生成 dev 插件清单并启动（等价于 cd nsh-app && nsh run，TSX 热更新）
npm run check    # 自动生成 dev 清单 + 类型检查 + Rust crate
npm run test     # 自动生成 dev 清单 + headless 端到端测试
npm run build    # 自动生成 release 清单并构建 bundle（JS + 字节码）

node scripts/gen-registry.mjs         # 手动切到发布态：只留内置插件（默认）
npm run package:macos   # release 清单 + 打包 .app → dist/macos（显示阶段与已用时）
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
>
> `nsh package` 每个步骤只在完成后打印一行。现编 release runner 是 fat LTO 单 codegen unit
> 的链接，本机约 1.5 分钟完全没有输出，看起来像卡死。`npm run package:macos` /
> `npm run package:windows` 走 `scripts/package.mjs`，会显示 spinner、已用时和当前阶段；
> CI 等非 TTY 环境每 15 秒打印一行心跳。直接调 `nsh` 时加 `-v` 可以看到 cargo 的进度行。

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

### 原生插件包

11 个外置插件统一通过 `.nshpkg` 分发（插件运行时 nsh 0.9.0、宿主最低版本 0.9.2）。每次打开由独立 `AppView` / JS 引擎
渲染，使用原生 `host.call` 访问 `qingqi.*`，支持回调订阅、进程句柄与二进制数据。
开发模式可随宿主编译插件，发布模式通过工作台安装原生包。目前原生容器支持 macOS。

```bash
npm run plugins                               # 全部 11 个原生包和 plugins.json → dist/plugins/
npm run plugins -- --only qr-code              # 单独构建
npm run plugins -- --probe                     # 端到端探针
npm run plugins -- --out /tmp/qingqi-packages-test
cd nsh-app && nsh test tests/e2e/Package.test.tsx --target macos
```

用户在插件工作台填写 `.nshpkg` 或文件夹路径、选择本地包或文件夹（文件夹内全部 `.nshpkg` 批量安装），或浏览 Release 索引安装。
安装完成后即可在启动器搜索。工作台的「加载外置插件」按钮重新读取已安装目录。

「验证插件签名」默认关闭并持久保存，安装和下一次打开时采用当前值。
关闭时验证包结构、资源路径、哈希与最低运行时版本并执行源码。
开启时使用官方 `TrustStore` 验证签名、证书及已接受 build 记录。
可信根配置在 `nsh-app/plugin-roots.json`，修改后重建宿主。构建默认在 `.nsh/plugin-dev-keys/`
生成开发密钥，也可用 `--key` 与 `--cert` 提供发布密钥及证书。

| 产物 | 内容 |
|---|---|
| `QingQi-<版本>-<平台>.zip` | 宿主安装包，包含剪贴板、设置、关于、托盘和插件工作台 |
| `<插件 id>-<版本>.nshpkg` | 单个原生插件的代码、资源、能力声明与签名 |
| `plugins.json` | Release 插件索引，包含版本、大小与 SHA-256 |

构建和安装流程见 [打包与分发](docs/distribution.md)。

## 插件

| 插件 | 形态 | 真实能力 |
|---|---|---|
| 启动器 | 主窗口 | 统一评分搜索（关键词 + 意图 + 使用频率）、内联画布、`⌥↵` 分离；应用索引与插件命令共用一套评分轴 |
| 剪贴板历史 | 窗口 | SQLite 存文本、图片落盘、虚拟列表 + 滚动分页（每页 40 条）、筛选、置顶与回写 |
| JSON 解析 | 内联 | Rust `serde_json`：格式化 / 压缩 / 校验 / JSONPath |
| 二维码 | 内联 | 输入实时生成（Rust `qrcode` + Canvas）、剪贴板图片识别、历史记录，一键复制 / 另存 PNG |
| 图片压缩 | 内联 | Rust `image` 真实解码重编码（PNG/JPEG/WebP） |
| 快速启动 | 窗口 | 真实 `spawn` / `run`，流式 stdout，可停止 |
| 下载管理器 | 窗口 | `fetch` 流式落盘、进度事件、暂停/继续/删除 |
| API 调试器 | 窗口 | 真实 HTTP 请求，集合与环境变量持久化 |
| HTTP 抓包 | 窗口 | Rust 本地代理（127.0.0.1:8899），可选 HTTPS 解密（MITM，需手动安装并信任导出的 CA） |
| 远程管理 | 窗口 | `ssh` 子进程终端 + SFTP 面板 |
| 外接屏优化 | 窗口 | CoreGraphics 真实模式表与切换，15 秒未确认自动回滚 |
| 防窥屏 | 窗口 | 全屏遮罩窗口（floating level），密码退出 |
| 系统设置 / 关于 / 托盘 / 插件工作台 | 窗口 | 内置插件：偏好、诊断、托盘菜单与插件安装管理 |
| 时间戳换算（模板示例） | 内联 | 模板插件示例：只声明模式与回调，不写 JSX |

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
├── scripts/build-nshpkg.mjs    原生包 + plugins.json（`--probe` 生成测试夹具）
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
