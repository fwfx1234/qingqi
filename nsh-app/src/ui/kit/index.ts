// 设计系统控件库：度量与观感逐项对齐 docs/design/refactor/03-ui-design.html。
//
// 约定（与设计稿 CSS 一一对应）：
// - 圆角：控件 6 / 卡片 10 / 面板 14 / 窗口 16（theme.json 提供 token）
// - 字号：11 / 12 / 13 / 15 / 20，行高 16 / 17 / 19 / 22 / 28（固定 px，抵消字体 ascender 差异）
// - 颜色只走语义 token：primary=青瓷、accent=青瓷浅底、secondary=侧栏、muted=悬停、destructive/success/warning
// - 所有按钮、标签单行不收缩（white-space:nowrap 等价于 shrink-0 + numberOfLines:1）
//
// 插件只组合这里导出的控件，不重复手写裸色块，避免包化后 UI 漂移。
// 按职责分文件：text（排版）/ buttons（按钮）/ inputs（输入与选择）/
// feedback（标牌与状态）/ code（代码与表格）/ layout（布局与空态）/ overlay（浮层与表单行）。
export * from "./text";
export * from "./buttons";
export * from "./inputs";
export * from "./feedback";
export * from "./code";
export * from "./layout";
export * from "./overlay";
