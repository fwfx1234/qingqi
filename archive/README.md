# 归档：GPUI 版本的实现

`gpui/` 是青柒 0.9.x 的旧实现（Rust + GPUI 0.2.2，13 个 `qingqi-feature-*` crate）。
它已经不再参与构建，也不在 `nsh-app` 的依赖里，只作为**行为参考**保留：

- 业务逻辑（命令评分、剪贴板、下载队列、显示器模式枚举、抓包代理等）在迁移到
  `nsh-app/ext/qingqi-native` 与 `nsh-app/src/core` 时被逐条对照过；
- `docs/design/README.md` 的「代码」一列仍指向这里的路径，方便回看设计稿对应的旧实现；
- 不要在这里继续加东西。新的实现只写 `nsh-app/`。

真正的产品代码：

```
nsh-app/                 NSH 应用（TSX 界面 + Rust nshm 原生能力）
nsh-app/ext/qingqi-native/
nsh-app/plugins/         10 个动态插件（.nshpkg 的源码形态）
nsh-app/src/builtin/     4 个内置插件（剪贴板 / 设置 / 关于 / 托盘）
nsh-app/src/sdk/         插件契约（definePlugin + qingqi 宿主 API）
```

要重新编译归档代码（一般不需要）：

```bash
cd archive/gpui && cargo build --workspace
```
