# 设计文档

> 本目录只保留最新一版设计交付：`refactor/`（41 图卡，2026-12-08）。
> 旧设计规范、旧版 27 张参考稿、以及 `audit/`、`final-audit/`、`final-audit-v2/`、`final-audit-v3/` 等中间版本已清理。

## 从哪里读

| 入口 | 内容 |
|---|---|
| [`refactor/00-README.md`](refactor/00-README.md) | 设计交付总览：结论、功能清单、平台差异、验收 |
| [`refactor/01-visual-system.md`](refactor/01-visual-system.md) | 视觉规范：颜色、字体、度量、材质、交互 |
| [`refactor/02-feature-audit.md`](refactor/02-feature-audit.md) | 功能盘点与旧稿逐张对照 |
| [`refactor/03-ui-design.html`](refactor/03-ui-design.html) | 可交互高保真稿（macOS / Windows + Light / Dark） |
| [`refactor/03-implementation-map.md`](refactor/03-implementation-map.md) | 面向 TSX + nsh 的落地映射 |
| [`refactor/05-titlebar-env-audit.md`](refactor/05-titlebar-env-audit.md) | 标题栏双平台修复规格 |
| [`refactor/06-plugin-feature-audit.md`](refactor/06-plugin-feature-audit.md) | 逐插件功能核实与缺口 |
| [`refactor/07-competitor-download-capture.md`](refactor/07-competitor-download-capture.md) | 下载 / 抓包竞品对标 |
| [`refactor/08-competitor-ssh-api.md`](refactor/08-competitor-ssh-api.md) | SSH / API 竞品对标 |
| [`refactor/09-final-audit.md`](refactor/09-final-audit.md) | 41 图卡最终验收 |

## 图片

- `refactor/images/`：每平台分区图 + 整页长图，入口见 `refactor/images/图片索引.html`。
- `refactor/images/final-audit-v4/`：41 图卡 × 双平台逐张验收截图，当前唯一有效版本。

## 设计资产

- `tokens/`：W3C DTCG 与 CSS 变量。
- `icons/`：16 个插件线性图标（`currentColor`）。
