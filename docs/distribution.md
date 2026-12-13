# 打包与分发

适用 NSH 0.9.0。宿主包含基座及内置插件，11 个外置插件通过 `.nshpkg` 独立分发。
原生插件容器当前支持 macOS。

## 构建

```bash
npm run plugins
npm run plugins -- --only qr-code,ssh
npm run plugins -- --out dist/plugins --host 0.9.2
npm run plugins -- --key /path/release.secret --cert /path/release.cert
npm run package:macos
```

`build-nshpkg.mjs` 遍历全部带 `nsh.json` 的插件目录，要求存在 `package.tsx`，调用
`nsh publish` 和 `nsh verify`，生成 11 个原生包及 schema 2 的 `plugins.json` 索引。
每个包包含 JS 源码、QuickJS 字节码、source map、manifest 资源与能力声明。
Rust 扩展在宿主构建时链接。

未指定密钥时，脚本在已忽略的 `.nsh/plugin-dev-keys/` 生成本地开发密钥与证书。
发布脚本支持用 `--key`、`--cert` 传入发布者密钥及证书。

`scripts/package.mjs` 是 `nsh package` 的薄包装：先跑 `gen-registry.mjs --release`，再以
`nsh -v package` 运行，把 cargo 的 `Compiling` / `Finished` 转成一行状态（spinner、已用时、
当前阶段）；非 TTY（CI、IDE 任务面板）改为每 15 秒一行心跳。其余参数原样透传：

```bash
npm run package:macos -- --app-version 0.9.3 --sign "Developer ID Application: …"
```

**为什么需要这层**：`nsh package` 每个步骤只在完成后打印一行。每次打包 nsh 都会重写
runner 入口，Cargo 因此重新执行 release runner 的 fat LTO（单 codegen unit）链接，本机约
1.5 分钟，中间没有任何输出，看起来就像卡死。包装层解决的是「看不到进度」，不是加快编译；
直接调 `nsh` 时加 `-v` 也能看到 cargo 的进度行。

macOS 27（Xcode 27）本机打包时，`nsh package` 会现编 release runner。Rust 1.97 的
strip 后处理会让 proc-macro dylib 的 `__LINKEDIT` 字符串表落在 4 字节边界，dyld 直接
拒收（`mis-aligned LINKEDIT string pool`）。仓库根 `.cargo/config.toml` 用
`[profile.runner] strip = "none"` 规避（Rust 1.98 已修复，见 rust-lang/rust#157750）；
只要在仓库内执行 `nsh package`，Cargo 就会读到这份配置。若从其它目录调用，可显式传
`CARGO_PROFILE_RUNNER_STRIP=none`。

## 安装与运行

工作台支持本地 `.nshpkg` 或文件夹路径、系统文件选择器（可选包或文件夹）、HTTP(S) 下载地址与 Release 索引。
Release 索引提供 GitHub / Gitee 两个渠道，各自记住自己的索引地址：GitHub 直接下载 `plugins.json`，
Gitee 默认走 `api/v5/repos/<owner>/<repo>/releases/latest` 解析最新 Release 的 `plugins.json` 附件。
下载使用流式传输，可按索引 SHA-256 校验。安装完成后命令进入启动器目录。
「加载外置插件」重新扫描安装记录。

```text
<dataDir>/qingqi/plugins/
├── packages/<id>/current.json
├── packages/<id>/<sha256>/plugin.nshpkg
├── assets/<id>/<sha256>/...
└── trust/...
```

`PackagePlugins.install` 校验包与 manifest，以内容哈希归档，原子替换安装记录。
`prepare` 在每次打开前重新读取包，校验身份、哈希与兼容性，生成一次性加载凭据。
`PluginPackage` 将凭据交给 Rust 原生组件，每次挂载创建独立 `AppView` 与 JS 引擎。
更新和卸载会关闭旧实例、释放宿主 API 订阅与进程句柄，卸载保留插件用户数据及信任库记录。

插件入口使用 `mountPackagePlugin`。JSX 与模板插件均在包内执行，模板仍使用统一的
`TemplateView` 渲染。输入、功能入口和形态由会话参数传入，参数更新通过原生事件发送。
`qingqi.call` 通道传输 API 请求、回调与返回句柄，`qingqi.callback` 回传订阅和进程输出。
收到首帧 ready 后撤掉加载层并接受包版本。加载层从挂载起就盖住原生视图（防首帧闪白/闪黑），
文字提示延迟 150ms 出现，60ms 级的热打开不再闪一下「加载中…」。

### 打开耗时（2026-12-12 本机实测）

在 macOS 开发宿主上按 `perf.log` 的分段埋点实测，连续打开 73–291 KB 的包：

| 阶段 | 首次打开 | 再次打开 |
|---|---|---|
| `prepare`：读包、校验哈希、解资源、发凭据 | 4–5 ms | 1–2 ms |
| 原生视图创建、JS 引擎装载、插件首次 `render` | 2–55 ms | 2–55 ms |
| 首帧确认（两帧 `requestAnimationFrame`） | ≈20 ms | ≈20 ms |
| 到 `ready` 合计 | 45–80 ms | 25–60 ms |

结论：包 I/O 与校验只占个位数毫秒，剩余时间主要是插件自身首屏与两帧首帧确认。
继续优化时先看插件 `render` 的首屏成本，而不是再压缩包加载；采集点写入
`<data>/qingqi/logs/perf.log`（同时输出 `[perf]` 宿主日志），新增阶段用
`core/perf.ts` 的 `markOpen` / `finishOpen`。

## 签名开关

工作台的「验证插件签名」对应 `verifyPluginSignatures`，默认 `false`，旧配置也取关闭。
安装与每次打开均读取当前设置，已打开实例在下次打开时采用新值。

- 关闭时执行源码，校验 NSHP 结构、资源路径、文件哈希及最低运行时版本。
- 开启时使用官方 `TrustStore` 验证签名、证书与已接受的 build 记录，可使用匹配运行时的字节码。
- 可信根来自 `nsh-app/plugin-roots.json` 中的 base64 公钥数组，修改后重建宿主，初始数组为空。

插件可使用宿主提供的文件、进程、网络等能力，安装来源由用户自行选择。
防窥插件另声明覆盖层窗口和图片读取能力。

## Release

`.github/workflows/release.yml` 的插件任务使用 `build-nshpkg.mjs` 生成包和索引，
发布任务收集 `.nshpkg`、宿主安装包与 `plugins.json`。发布态注册表只包含内置插件，
开发态保留随宿主编译的官方插件，已安装的同 id 原生包优先。

## 验证

```bash
npm run plugins -- --out /tmp/qingqi-packages-test
npm run plugins -- --probe
cd nsh-app
nsh check
nsh test tests/e2e/Package.test.tsx --target macos
nsh test tests/regression/PluginLoading.test.tsx
```

原生测试逐个安装并启动 11 个包，探针验证宿主 RPC。协议回归测试覆盖首帧握手、
回调、句柄方法与二进制数据。Rust 测试覆盖签名开关和损坏包拒绝。

Windows / Linux 的原生视图适配、跨形态状态恢复和更新启动失败回滚仍待实现。
