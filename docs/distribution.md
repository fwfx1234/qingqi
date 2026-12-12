# 打包与分发（宿主 + 插件包 + GitHub Release）

> 状态：v1 · 2026-12-09
> 适用：`nsh-app`（nsh 0.8.1）
> 配套：[plugin-platform.md](plugin-platform.md)（平台规划）、[plugin-api.md](plugin-api.md)（宿主 API 契约）

---

## 0. 一句话结论

**宿主安装包里只有基座 + 剪贴板等内置插件；其余插件以「静态 web 包」形式从 GitHub Release 下载，宿主用 `<WebView>` 内嵌渲染，通过 postMessage 通道桥接 `qingqi.*`。**

```
GitHub Release
├── QingQi-0.9.2-macos-arm64.zip     宿主（只有内置插件）
├── QingQi-0.9.2-windows-x64.zip
├── plugins.json                    插件索引（版本 / sha256 / 说明）
├── com.qingqi.qr-code-1.0.0.nshplug    单个插件包（zip）
├── com.qingqi.json-parser-1.0.0.nshplug
└── latest.json                     宿主自更新清单（nsh update-manifest 生成）
```

---

## 1. 为什么不是「运行期加载 JSX」

nsh 0.8.1 的三条实测结论决定了插件包不能是「一段下载来的 JS」：

| # | 事实 | 后果 |
|---|---|---|
| 1 | 正式构建禁用 `eval` / `new Function`（`nsh runs no code from strings`） | 插件逻辑不能用字符串代码执行 |
| 2 | `import()` 的路径必须构建期已知（`nsh build --split` 只切自己打包过的模块） | 宿主无法 `import` 目录里新出现的任意文件 |
| 3 | `WebView` 的 `src` 只接受 `http(s)`，`file://` 被拒绝（`ERR_ACCESS_DENIED`） | 插件资源要由本地 HTTP 服务提供 |

而 `WebView` 同时提供了完整的双向通道，这是唯一能「下载即用 + 内联画布」的路径：

| 方向 | 机制 | 实测 |
|---|---|---|
| 页面 → 宿主 | 页面调用 `window.nsh.postMessage(data)`，宿主 `onMessage` 收到 | ✅ |
| 宿主 → 页面 | `WebViewRef.evaluate(script)`，返回 Promise | ✅ |
| 页面能力 | `webview` / `webview.input` / `webview.runtimeOrigin` 能力位 | ✅ |

因此插件是**前端工程**，宿主只是它的容器与能力提供方。

---

## 2. 两层包

### 2.1 宿主包（`nsh package`）

| 项 | 值 |
|---|---|
| 元数据 | 根 `nsh.json`（name/id/version/icon） |
| 构建 | `nsh package --target macos\|windows\|linux --app-version X.Y.Z` |
| 内置插件 | 剪贴板、设置、关于、托盘、插件工作台（`src/builtin/`） |
| 是否含官方插件 | **不含**。`src/core/registry.generated.ts` 由 `scripts/gen-registry.mjs` 生成，**默认就是空清单**；`--dev` 才把官方插件临时编进宿主跑测试 |

宿主不认识的插件在启动器里不存在，只出现在「插件工作台 → 在线插件」列表里。

### 2.2 插件包（`.nshplug`，本质是 zip）

```
com.qingqi.qr-code-1.0.0.nshplug
├── plugin.json        # 元数据 + 启动参数（宿主只读这个文件做索引）
└── web/               # 静态站点（index.html + 资源）
    ├── index.html
    └── assets/…
```

`plugin.json`：

```json
{
  "id": "com.qingqi.qr-code",
  "name": "二维码",
  "version": "1.0.0",
  "apiVersion": "1.0",
  "minHost": "0.9.2",
  "entry": "web/index.html",
  "icon": "qr",
  "description": "文本生成二维码，或从图片识别",
  "keywords": ["二维码", "qr", "扫码"],
  "features": [{ "id": "open", "title": "二维码", "cmds": ["qr", "二维码"] }],
  "form": "inline",
  "window": { "width": 900, "height": 680 }
}
```

- `entry` 相对包根目录，宿主把它拼到本地服务地址上。
- `features` 用于命令目录（启动器搜索、前缀匹配），字段与 `FeatureDescriptor` 一致。
- 缺 `plugin.json` 的包直接拒装并在工作台报错。
- **布局必须与 `entry` 对齐**：`nsh package --out X` 会把站点写进 `X/<appId>/`，打包脚本会把它压平成
  `web/`；即便某个包忘了压平，宿主侧 `hoist()` 也会按 `entry` 是否存在往下探一层，探完还缺入口就直接拒装
  （宁可报错，也不留一个白屏的插件目录）。

### 2.3 插件索引 `plugins.json`

挂在同一个 Release 上，宿主拉一次就能列出全部可安装插件：

```json
{
  "schema": 1,
  "host": "0.9.2",
  "plugins": [
    {
      "id": "com.qingqi.qr-code",
      "name": "二维码",
      "version": "1.0.0",
      "minHost": "0.9.2",
      "description": "文本生成二维码，或从图片识别",
      "icon": "qr",
      "size": 812344,
      "sha256": "…",
      "file": "com.qingqi.qr-code-1.0.0.nshplug"
    }
  ]
}
```

`file` 与 `plugins.json` 同目录（Release 的下载地址前缀）。宿主下载后先校验 `sha256` 再解包，校验失败不落盘。

---

## 3. 安装目录

| 场景 | 路径 |
|---|---|
| 用户安装的插件 | `<dataDir>/qingqi/plugins/<id>/{plugin.json,web/}` |
| 内置（随宿主，只读） | 宿主包内，编译进 bundle |
| 索引缓存 | `<dataDir>/qingqi/plugins/.registry.json` |
| 下载临时文件 | `<dataDir>/qingqi/plugins/.download/<file>` |

`<dataDir>` 由 nsh 给出（macOS：`~/Library/Application Support/com.qingqi.launcher`）。

### 3.1 用户侧安装入口

宿主包不带官方插件，启动器里搜「插件工作台」即可安装：

| 入口 | 操作 |
|---|---|
| 选择本地包 | 点「选择本地包」，用系统选择器挑下载的 `.nshplug`；文件先落到临时收件目录，再交给宿主解包 |
| 手动填地址 | 安装条里填 `.nshplug` 绝对路径或 `https://…` 直链，点「安装」 |
| GitHub Release | 点「浏览 Release」，拉 `plugins.json` 列出插件，逐个下载安装；索引地址可改成自己的 fork |

三种入口最后都走同一个 `Plugins::install`：按 `entry` 校正包内布局、校验入口存在，再写进安装目录。
卸载会删除安装目录并即时从命令目录里移除，不需要重启宿主。

---

## 4. 运行链路

```
启动器搜索
  └─ catalog（内置 features + 已安装插件的 features）
       └─ 命中 → 打开插件
            ├─ 内联画布：<PluginWeb> 填进 InlineCanvas
            └─ 独立窗口：<PluginWeb> 填进 PluginWindow 的 Chrome
                 ├─ 本地静态服务 http://127.0.0.1:<port>/<id>/web/index.html
                 ├─ <WebView src onMessage={…} ref={…}>
                 └─ 桥：请求 {seq, path, args} → 宿主 createHostApi(id) → evaluate 回包
```

桥协议（JSON 单行，两侧都用）：

```ts
// 插件 → 宿主
{ "kind": "call", "seq": 1, "path": "fs.read", "args": ["/tmp/a.txt"] }

// 宿主 → 插件（通过 evaluate 注入 window.__qingqiSettle(<json>)）
{ "kind": "settle", "seq": 1, "ok": true, "value": "…" }
{ "kind": "settle", "seq": 1, "ok": false, "error": { "code": "E_IO", "message": "…" } }

// 宿主 → 插件（生命周期）
{ "kind": "session", "input": "搜索词", "form": "inline" }

// 插件 → 宿主（生命周期）
{ "kind": "note", "text": "已节省 2.1 MB" }
{ "kind": "ready" }   // 界面已画出第一帧，宿主撤掉加载层
```

### 4.1 通道落在哪一扇窗口（踩过的坑）

`nsh package --target web` 产出的站点里，**业务代码跑在同源的 `about:blank` iframe 中**：
在那个沙箱里 `window.location.href === "about:blank"`、`document` 在、`Proxy` 在、`fetch` 在，
但 `window.nsh` 是 `undefined`——宿主注入的 `window.nsh` 挂在**父窗口**（真正加载页面的那扇）上。

所以 `src/sdk/web-bridge.ts` 做两件事：

1. **发消息**：沿 `self → parent → top` 找第一个有 `nsh.postMessage` 的窗口；
2. **收回包**：把 `__qingqiSettle` / `__qingqiSession` 同时挂到这三扇窗口上。同源可直接赋值，
   宿主的 `evaluate("__qingqiSettle(…)")` 在本页执行就能命中该函数。

漏掉第 1 步的表现是「页面正常渲染但宿主永远收不到消息」；漏掉第 2 步的表现是「收到消息但插件一直在等待回包」。
`Bridge.test.tsx` 用真实 `.nshplug` 端到端跑这两条（页面调 `qingqi.app.info()` → 宿主回包 → 结果写进
`fs` / 剪贴板，再从宿主侧断言）。

插件侧 SDK（`nsh-app/src/sdk/web-entry.ts`，与内置形态共用同一份 `index.tsx`）：

```tsx
// plugins/qr-code/web.tsx —— 整个 web 入口就这三行
import plugin from "./index";
import { mountWebPlugin } from "../../src/sdk/web-entry";

mountWebPlugin("com.qingqi.qr-code", plugin);
```

`mountWebPlugin` 装桥（`installWebBridge`）后，用 `createWebContext(id)` 渲染与宿主里同一个
`render(ctx)`：`qingqi` 是 Proxy，按 `a.b.c` 的路径转发成一次 RPC，形状与宿主 SDK 完全一致，
插件代码不区分「跑在宿主里」还是「跑在 WebView 里」。

---

## 5. 构建与发布

### 5.1 本地

```bash
# 宿主（默认内置全部插件，便于开发）
node scripts/gen-registry.mjs            # 写 src/core/registry.generated.ts
cd nsh-app && nsh package --target macos --app-version 0.9.2

# 发布用宿主（只有内置插件）
node scripts/gen-registry.mjs --release

# 插件包 + 索引
node scripts/build-plugins.mjs --out dist/plugins --host 0.9.2
```

macOS 27（Xcode 27）本机打包时，`nsh package` 会现编 release runner。Rust 1.97 的
strip 后处理会让 proc-macro dylib 的 `__LINKEDIT` 字符串表落在 4 字节边界，dyld 直接
拒收（`mis-aligned LINKEDIT string pool`）。仓库根 `.cargo/config.toml` 用
`[profile.runner] strip = "none"` 规避（Rust 1.98 已修复，见 rust-lang/rust#157750）；
只要在仓库内执行 `nsh package`，Cargo 就会读到这份配置。若从其它目录调用，可显式传
`CARGO_PROFILE_RUNNER_STRIP=none`。

### 5.2 CI（`.github/workflows/release.yml`）

打 tag `v*` 时：

| job | 内容 | 产物 |
|---|---|---|
| `plugins` | `build-plugins.mjs`，逐个插件 `nsh package --target web` 后打包 | `*.nshplug` + `plugins.json` |
| `host-macos` | arm64 / x86_64 两个包 | `QingQi-<v>-macos-<arch>.zip` |
| `host-windows` | x64 | `.zip` |
| `host-linux` | x64 | `.tar.gz` |
| `release` | 汇总上述产物 + `latest.json` | GitHub Release |

宿主 job 在构建前跑 `gen-registry.mjs --release`，保证发布包里只有内置插件。

### 5.3 版本与兼容

- 插件 `version` 独立于宿主；`minHost` 不足时宿主拒绝安装并提示升级。
- `apiVersion` 不变则插件不需要随宿主重发；宿主新增能力只加不改。
- 宿主自更新走 nsh 的 `updater.packages`（`latest.json` 由 `nsh update-manifest` 生成并签名）。

---

## 6. 安全立场

沿用 [plugin-platform.md §6](plugin-platform.md)：

- 插件包**不验签**，只校验 `sha256` 防传输损坏，不防恶意。
- 插件页面拿到的是宿主 `qingqi.*` 全量能力（文件、进程、网络、剪贴板、系统设置）。
- 宿主对插件页面启用 `incognito` 关闭、只允许 `127.0.0.1` 一个 origin，避免顺手拿到外网页面。
- 责任在使用者：安装即表示信任来源。

---

## 7. 待办

| # | 项 | 落点 | 状态 |
|---|---|---|---|
| 1 | 本地静态服务（Rust，127.0.0.1 + 随机端口） | `ext/qingqi-native/src/plugins.rs` `Plugins.serve` | ✅ |
| 2 | `.nshplug` 安装 / 卸载 / 列表 / sha256 / 下载 | 同上 `install` / `remove` / `list` / `sha256` / `download` | ✅ |
| 3 | `PluginWeb` 宿主组件 + 双向桥 | `src/host/PluginWeb.tsx` | ✅ |
| 4 | 插件侧桥接 SDK（同一份 `Qingqi` 类型） | `src/sdk/web-bridge.ts`、`src/sdk/web-entry.ts` | ✅ |
| 5 | 插件中心：本地路径 / URL 安装、Release 索引 | `src/core/webplugins.tsx`、`src/core/plugin-index.ts`、插件工作台 | ✅ |
| 6 | 宿主按构建模式决定内置插件 | `scripts/gen-registry.mjs` → `registry.generated.ts` | ✅ |
| 7 | 插件打包与索引 | `scripts/build-plugins.mjs` | ✅ |
| 8 | CI：宿主矩阵 + 插件包 + Release | `.github/workflows/release.yml`、`quality.yml` | ✅ |
| 9 | 官方插件切到 web 构建（`web.tsx`） | `nsh package --target web` 全量通过：10 个可打包（`sample-template` 是 template 型，不走 web） | ✅ |

验证过的链路（`node scripts/build-plugins.mjs --probe` 生成探针包 → `nsh test Bridge.test.tsx --target macos`，
装的是真实 `.nshplug`，不是模拟）：

1. 工作台填 `.nshplug` 路径 → 「安装」→ 解包到 `<data>/qingqi/plugins/<id>/`（入口不在声明位置直接拒装）；
2. 启动器立刻能搜到该插件（无需重启），内联画布起 `<WebView>`，页面里 nsh 应用正常挂载；
3. 页面调 `qingqi.app.info()` → 沿 `parent.nsh` 发 `{kind:"call"}` → 宿主 `createHostApi` 执行 →
   `evaluate` 回 `{kind:"settle"}` → 插件拿到 `{name:"QingQi", version:"0.9.2", nshVersion:"0.8.1"}`；
4. 同一份回包再驱动 `fs.write`（落 `/tmp`）与 `clipboard.writeText`，测试从**宿主侧**断言，
   证明「回包内容真的过了桥」，而不是页面自己编的字符串。

## 8. 已知限制

- headless 测试引擎不加载 WebView 内容，`nsh test`（不带 `--target`）只验证安装与目录可见，桥接断言要在 `--target macos` 下跑。
- `app.screenshot()` 画的是 nsh 自己那层，**WKWebView 的内容不在里面**：web 插件的界面无法用截图核对，
  只能靠页面内 `evaluate`（DOM 是否挂载）与宿主侧副作用（剪贴板、文件、store）判断。
- 每个插件包约 5.6 MB，其中 4 MB 的 `nsh.wasm` + 运行时脚本占绝大部分。
  宿主侧已做两件事降低打开成本：插件 WebView 不启用 `incognito`，可直接复用 nsh 预热的
  WKWebView（首次打开省掉进程/配置初始化）；静态服务对内容哈希命名的资源返回长期缓存头，
  同一端口下第二次打开不再重新下载 wasm。后续可考虑多个插件共用一个运行时目录。
- 插件页面拿到的 capabilities 仍是宿主的那一份（`webview.hosts` 只放 `127.0.0.1`），外部页面进不来。
- 静态服务把端口写在插件根目录的 `.server-port` 里，重启后优先复用同一端口，让 WebView 的磁盘缓存继续命中；
  端口被占用时才退回随机端口。页面仍建议用 `qingqi.store` 持久化，不要依赖 `localStorage`。
- `plugins.json` 与包不验签，只校验 sha256。
- **macOS 27 的 LINKEDIT 问题**：`nsh package --target macos` 会在 `target/runner` 里现编一份
  release runner，需要与 nsh 0.8.1 匹配的工具链（它要求 rustc 1.97）。rustc 1.97 的 strip
  后处理会让 proc-macro dylib 的 `__LINKEDIT` 字符串表 4 字节对齐，macOS 27 的 dyld 会报
  `mis-aligned LINKEDIT string pool` 并拒绝加载。仓库已在 `.cargo/config.toml` 为 `runner`
  profile 关掉 strip，本机可直接打包；升级到 Rust 1.98+ 后可移除该配置。插件包的
  `nsh package --target web` 不受影响。
