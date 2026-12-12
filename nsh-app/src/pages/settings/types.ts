// 系统设置共享类型：模型持有的 signal / 动作与权限检测文案。
// 单独放 types 里，分类组件只依赖类型，不反向依赖 use-settings，避免循环导入。
import type { Signal } from "nsh";
import type { PluginRow } from "../../core/registry";

/** 八个分类共享的模型：由 useSettings 创建，按分类传给 *Section 组件。 */
export interface SettingsModel {
  /** 当前选中的分类 label（侧栏高亮与内容区分发共用）。 */
  category: Signal<string>;
  /** 侧栏搜索词。 */
  query: Signal<string>;
  /** 底部状态栏 notice 文案。 */
  notice: Signal<string>;
  /** 开机自启动。 */
  autoStart: Signal<boolean>;
  /** 剪贴板权限检测状态。 */
  clipboardCheck: Signal<string>;
  /** 通知权限检测状态。 */
  notifyCheck: Signal<string>;
  /** 文件访问检测状态。 */
  fileCheck: Signal<string>;
  /** 进程执行检测状态。 */
  execCheck: Signal<string>;
  /** 应用索引统计。 */
  apps: Signal<{ count: number; at: number }>;
  /** 存储键数量。 */
  storageKeys: Signal<number>;
  /** 设置开机自启动。 */
  setAutoStart: (next: boolean) => void;
  /** 重新扫描应用索引。 */
  scanApps: () => void;
  /** 更新快捷键。 */
  updateShortcut: (which: "launcherKey" | "clipboardKey", value: string) => void;
  /** 恢复默认快捷键。 */
  resetShortcuts: () => void;
  /** 在系统文件管理器中打开路径。 */
  openPath: (path: string) => void;
  /** 已启用插件数量。 */
  enabledCount: () => number;
  /** 插件清单。 */
  pluginList: () => PluginRow[];
  /** 重新检测四项权限 / 能力（初始化与诊断页共用）。 */
  recheck: () => void;
  /** 导出配置 JSON 到数据目录。 */
  exportConfig: () => Promise<void>;
  /** 复制数据目录路径。 */
  copyDataDir: () => Promise<void>;
  /** 复制诊断信息 JSON。 */
  copyDiagnostics: () => Promise<void>;
}
