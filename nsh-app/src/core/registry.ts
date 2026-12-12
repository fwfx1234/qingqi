// 插件注册表：内置插件随宿主编译，外置插件来自运行期安装的 `.nshpkg` 原生包。
// 安装 / 卸载只 bump `packages.tsx` 的版本号，目录由 `allDefinitions()` 重算，不重编译宿主。
import type { PluginDefinition } from "../sdk/types";
import { packageDefinitions, packageVersion } from "./packages";
import { HOST_PLUGINS } from "./registry.generated";

// 内置（随宿主）
import clipboard from "../builtin/clipboard";
import settings from "../builtin/system-settings";
import about from "../builtin/about";
import tray from "../builtin/tray";
import workbench from "../builtin/plugin-workbench";

/**
 * 随宿主发布的插件。
 *
 * `HOST_PLUGINS` 由 `scripts/gen-registry.mjs` 生成：开发版含全部官方插件，
 * 发布版（`--release`）为空 —— 官方插件改为从 GitHub Release 下载的 nshpkg 包，
 * 见 docs/distribution.md。
 */
export const DEFINITIONS: PluginDefinition[] = [clipboard, settings, about, tray, workbench, ...HOST_PLUGINS];


export function definitionOf(id: string): PluginDefinition | undefined {
  return allDefinitions().find((def) => def.id === id);
}

export function isBuiltin(id: string): boolean {
  return ["com.qingqi.clipboard", "com.qingqi.settings", "com.qingqi.about", "com.qingqi.tray", "com.qingqi.workbench"].includes(id);
}

/** 插件清单视图：设置页、关于页、命令面板共用一份，字段都来自 manifest。 */
export interface PluginRow {
  id: string;
  name: string;
  hint: string;
  /** 随宿主发布的内置插件。 */
  builtin: boolean;
  kind: "window" | "inline";
  type: string;
  version: string;
  api: string;
}

export function pluginList(): PluginRow[] {
  // 惰性求值：DEFINITIONS 由上面那组 import 建起来，模块初始化期读它会撞上暂时性死区
  return allDefinitions().map((def) => ({
    id: def.id,
    name: def.manifest.name,
    hint: def.manifest.description,
    builtin: isBuiltin(def.id),
    kind: (def.manifest.form ?? "inline") === "window" ? "window" : "inline",
    type: def.manifest.type ?? "jsx",
    version: "1.0.0",
    api: def.manifest.apiVersion,
  }));
}

/**
 * 合并三类插件：随宿主编译的内置插件、运行期安装的原生插件。
 * 所有目录/运行时查询都走这里，装/卸插件后只靠版本号驱动重算，不重编译宿主。
 */
export function allDefinitions(): PluginDefinition[] {
  packageVersion(); // 依赖版本号，确保信号变化后重算
  const installed = packageDefinitions();
  const installedIds = new Set(installed.map((def) => def.id));
  return [...DEFINITIONS.filter((def) => isBuiltin(def.id) || !installedIds.has(def.id)), ...installed.filter((def) => !isBuiltin(def.id))];
}
