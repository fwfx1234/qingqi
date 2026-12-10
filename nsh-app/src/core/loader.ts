// 运行期插件加载器（RuntimeLoader）：让 template 插件「放入目录即生效」，无需重编译宿主。
//
// nsh 的安全模型：正式构建禁用 eval / new Function（"nsh runs no code from strings"），
// 所以运行期插件不能携带 JS 源码。这里改用纯 JSON DSL 描述行为：插件包只给配置，
// 宿主用写死的解释器（本文件 interpret）执行 —— 数据与代码分离，符合 nsh 限制。
//
// plugin.json 结构：
// {
//   "id": "com.example.hello",
//   "manifest": { "name": "…", "description": "…", "icon": "zap", "form": "inline" },
//   "features": [{ "id": "open", "title": "…", "cmds": ["…"] }],
//   "template": {
//     "open": {
//       "mode": "doc",                          // none | list | doc
//       "enter": { "op": "template", "value": "收到：{{payload}}" },
//       "select": { "op": "copy" }              // 可选，list 模式点选时执行
//     }
//   }
// }
//
// enter op：text / template（{{payload}} 插值）/ timestamp / json / upper / lower / trim
// select op：copy（把 item.title 写入剪贴板）/ none
//
// .nshpkg 说明：nsh 0.8.1 的 .nshpkg 是「整包签名 + app 自更新」格式（NSHP），
// 一个 app 只有一个 running package；它用于更新整个 app，不是插件分发格式。
// 插件分发用本加载器的 plugin.json 包。
import * as fsp from "fs/promises";
import { signal } from "nsh";
import type { FeatureDescriptor, PluginDefinition, PluginManifest, TemplateAction, TemplateHandler, TemplateListItem } from "../sdk/types";
import { createHostApi } from "../sdk/host-api";
import { releasePluginState } from "./runtime";
import { paths } from "./paths";

export interface EnterOp {
  op: "text" | "template" | "timestamp" | "json" | "upper" | "lower" | "trim";
  value?: string;
}

export interface ActionSpec {
  mode: "none" | "list" | "doc";
  enter?: EnterOp;
  select?: { op: "copy" | "none" };
}

export interface PluginPackage {
  id: string;
  manifest: PluginManifest;
  features: FeatureDescriptor[];
  template: Record<string, ActionSpec>;
  dir: string;
}

export interface LoadResult {
  id: string;
  ok: boolean;
  message: string;
}

export const runtimePlugins = signal<PluginDefinition[]>([]);
export const loadErrors = signal<string[]>([]);
export const loaderVersion = signal(0);

function bump() {
  loaderVersion.update((n) => n + 1);
}

const OPS = ["text", "template", "timestamp", "json", "upper", "lower", "trim"];

function validate(pkg: Partial<PluginPackage>): string | null {
  if (!pkg.id || !/^[a-z0-9.\-]+$/.test(pkg.id)) return "id 缺失或格式非法（只允许小写字母、数字、.、-）";
  if (!pkg.manifest?.name) return "manifest.name 缺失";
  if (!pkg.template || Object.keys(pkg.template).length === 0) return "template 为空（运行期插件必须是 template 类型）";
  for (const [action, spec] of Object.entries(pkg.template)) {
    if (!spec || !["none", "list", "doc"].includes(spec.mode)) return `template.${action}.mode 非法`;
    if (spec.enter && !OPS.includes(spec.enter.op)) return `template.${action}.enter.op 非法：${spec.enter.op}`;
  }
  return null;
}

/** 执行 enter 操作（宿主解释器，不执行任何字符串代码）。 */
function interpret(spec: ActionSpec, action: TemplateAction): string | TemplateListItem[] {
  const payload = action.payload ?? "";
  const op = spec.enter ?? { op: "text", value: "" };
  switch (op.op) {
    case "text":
      return op.value ?? "";
    case "template":
      return (op.value ?? "").replace(/\{\{payload\}\}/g, payload);
    case "upper":
      return payload.toUpperCase();
    case "lower":
      return payload.toLowerCase();
    case "trim":
      return payload.trim();
    case "json": {
      try {
        return JSON.stringify(JSON.parse(payload), null, 2);
      } catch (error) {
        return `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case "timestamp": {
      const numeric = Number(payload);
      const ms = Number.isFinite(numeric) ? (payload.length === 10 ? numeric * 1000 : numeric) : Date.parse(payload);
      if (!Number.isFinite(ms)) return [{ title: "无法识别", description: "输入秒 / 毫秒时间戳，或日期字符串" }];
      const date = new Date(ms);
      const pad = (n: number) => String(n).padStart(2, "0");
      const local = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
      return [
        { title: String(Math.floor(ms / 1000)), description: "秒级时间戳" },
        { title: String(ms), description: "毫秒级时间戳" },
        { title: date.toISOString(), description: "ISO 8601 (UTC)" },
        { title: local, description: "本地时间" },
      ];
    }
    default:
      return "";
  }
}

/** 把 plugin.json 编译成可运行的 PluginDefinition。 */
export function compilePackage(pkg: PluginPackage): PluginDefinition {
  const hostApi = createHostApi(pkg.id);
  const template: Record<string, TemplateHandler> = {};
  for (const [action, spec] of Object.entries(pkg.template)) {
    template[action] = {
      mode: spec.mode,
      async enter(a) {
        return interpret(spec, a);
      },
      async select(_a, item) {
        if (spec.select?.op === "copy") await hostApi.clipboard.writeText(item.title);
      },
    };
  }
  return {
    id: pkg.id,
    manifest: { ...pkg.manifest, apiVersion: pkg.manifest.apiVersion ?? "1.0" },
    contributes: { features: pkg.features ?? [] },
    template,
  };
}

/** 扫描数据目录下的插件包（只读，不注册）。 */
export async function scanPluginDir(): Promise<PluginPackage[]> {
  let entries: string[];
  try {
    entries = await fsp.readdir(paths.plugins);
  } catch {
    return [];
  }
  const found: PluginPackage[] = [];
  for (const name of entries) {
    try {
      const bytes = await fsp.readFile(`${paths.plugins}/${name}/plugin.json`);
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<PluginPackage>;
      const pkg: Partial<PluginPackage> = { ...parsed, id: parsed.id ?? name, dir: `${paths.plugins}/${name}` };
      const error = validate(pkg);
      if (error) {
        loadErrors.update((list) => [...list.filter((e) => !e.startsWith(`${name}:`)), `${name}: ${error}`]);
        continue;
      }
      found.push(pkg as PluginPackage);
    } catch (error) {
      loadErrors.update((list) => [
        ...list.filter((e) => !e.startsWith(`${name}:`)),
        `${name}: 读取失败 ${error instanceof Error ? error.message : String(error)}`,
      ]);
    }
  }
  return found;
}

/** 扫描并注册所有运行期插件。 */
export async function loadPlugins(): Promise<LoadResult[]> {
  loadErrors.set([]);
  const packages = await scanPluginDir();
  const results: LoadResult[] = [];
  const next: PluginDefinition[] = [];
  for (const pkg of packages) {
    try {
      next.push(compilePackage(pkg));
      results.push({ id: pkg.id, ok: true, message: `已加载 ${Object.keys(pkg.template).length} 个 action` });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ id: pkg.id, ok: false, message });
      loadErrors.update((list) => [...list, `${pkg.id}: 编译失败 ${message}`]);
    }
  }
  runtimePlugins.set(next);
  bump();
  return results;
}

/** 卸载单个运行期插件（本次运行内生效）。 */
export function unloadPlugin(id: string): void {
  runtimePlugins.update((list) => list.filter((def) => def.id !== id));
  releasePluginState(id);
  bump();
}

/** 打包：把插件定义导出为 JSON 包，写到数据目录的 exports 下。 */
export async function exportPlugin(def: PluginDefinition): Promise<string> {
  const pkg: PluginPackage = {
    id: def.id,
    manifest: def.manifest,
    features: def.contributes?.features ?? [],
    template: {},
    dir: "",
  };
  const dir = `${paths.data}/exports`;
  await fsp.mkdir(dir, { recursive: true });
  const file = `${dir}/${def.id.replace(/[^a-z0-9.\-]/g, "_")}.json`;
  await fsp.writeFile(file, JSON.stringify(pkg, null, 2));
  return file;
}

/** 安装：把 JSON 包文本写入 plugins 目录。 */
export async function installPlugin(raw: string): Promise<string> {
  const parsed = JSON.parse(raw) as Partial<PluginPackage>;
  const error = validate(parsed);
  if (error) throw new Error(error);
  const pkg = parsed as PluginPackage;
  const dir = `${paths.plugins}/${pkg.id.replace(/[^a-z0-9.\-]/g, "_")}`;
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(`${dir}/plugin.json`, JSON.stringify({ ...pkg, dir: undefined }, null, 2));
  return dir;
}
