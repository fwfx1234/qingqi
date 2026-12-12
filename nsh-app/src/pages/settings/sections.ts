// 系统设置分类元数据：侧栏顺序、导航 testID 文案与内容区组件的唯一来源。
// SystemSettings 只按 label 切换，不再维护第二份分类清单。
import type { JSX } from "nsh";
import { AppIndexSection } from "./AppIndexSection";
import { AppearanceSection } from "./AppearanceSection";
import { DataDirSection } from "./DataDirSection";
import { DiagnosticsSection } from "./DiagnosticsSection";
import { GeneralSection } from "./GeneralSection";
import { PluginsSection } from "./PluginsSection";
import { ShortcutSection } from "./ShortcutSection";
import { SystemCheckSection } from "./SystemCheckSection";
import type { SettingsModel } from "./types";

export interface SettingsSection {
  /** 稳定 id，只用于列表 key，不参与用户可见文案。 */
  id: string;
  /** 分类名：侧栏、`nav-*` testID 与状态栏共用，必须保持原样。 */
  label: string;
  /** 分类渲染组件；统一接收模型，避免把 signal 快照当 prop。 */
  Component: (props: { model: SettingsModel }) => JSX.Element;
}

/** 八个分类的顺序即侧栏顺序，与端到端测试的 `nav-*` 选择器一致。 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "general", label: "通用", Component: GeneralSection },
  { id: "appearance", label: "主题与外观", Component: AppearanceSection },
  { id: "shortcut", label: "快捷键", Component: ShortcutSection },
  { id: "plugins", label: "插件管理", Component: PluginsSection },
  { id: "app-index", label: "应用索引", Component: AppIndexSection },
  { id: "data-dir", label: "数据目录", Component: DataDirSection },
  { id: "system-check", label: "系统检测", Component: SystemCheckSection },
  { id: "diagnostics", label: "开发诊断", Component: DiagnosticsSection },
];

/** 默认分类取清单第一项，避免 useSettings 与元数据各写一份「通用」。 */
export const DEFAULT_SETTINGS_CATEGORY = SETTINGS_SECTIONS[0].label;

/** 侧栏搜索：保持旧逻辑，按分类名包含匹配；空搜索返回全部。 */
export function filterSettingsSections(query: string): SettingsSection[] {
  if (!query) return SETTINGS_SECTIONS;
  return SETTINGS_SECTIONS.filter((section) => section.label.includes(query));
}
