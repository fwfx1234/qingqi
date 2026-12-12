// 运行期安装的 web 插件：安装 / 卸载 / 列表 / 与本地静态服务对接。
//
// 插件是「静态 web 包」：`<dataDir>/qingqi/plugins/<id>/{plugin.json, web/…}`。
// Rust 侧 `Plugins` 模块负责解包、校验与静态服务；这里只把包变成 `PluginDefinition`，
// 让目录、搜索、内联画布、独立窗口都按同一套契约工作。见 docs/distribution.md。
import { Plugins } from "qingqi-native";
import { signal } from "nsh";
import type { FeatureDescriptor, PluginDefinition, PluginManifest } from "../sdk/types";
import { isHostError } from "../sdk/host-api";
import { PluginWeb } from "../host/PluginWeb";
import { paths } from "./paths";
import { loaderVersion } from "./loader";

/** 一个已安装插件的元数据（与 `plugin.json` 一致）。 */
export interface WebPackage {
  /** 反向域名 id。 */
  id: string;
  /** 显示名。 */
  name: string;
  /** 版本号，与宿主独立。 */
  version: string;
  /** 入口相对路径。 */
  entry: string;
  /** 一句话说明。 */
  description: string;
  /** 图标名。 */
  icon: string;
  /** 搜索关键词。 */
  keywords: string[];
  /** 命令入口。 */
  features: FeatureDescriptor[];
  /** 展示形态。 */
  form: "inline" | "window";
  /** 独立窗口度量。 */
  window?: { width?: number; height?: number; minWidth?: number; minHeight?: number };
  /** 安装目录。 */
  dir: string;
}

/** 已安装的 web 插件（界面列表与注册表共用）。 */
export const webPackages = signal<WebPackage[]>([]);
/** 本地静态服务地址；未就绪时为空串。 */
export const webBaseUrl = signal("");
/** 最近一次安装/卸载的结果说明。 */
export const webNotice = signal("");

/** 造一个与宿主同形状的错误（`name` + `code`），便于上层统一识别。 */
function fail(code: string, message: string): Error {
  const error = new Error(message);
  Object.assign(error, { name: "HostError", code });
  return error;
}

/** 把原生返回的 `{ok,error,data}` 拆开：失败抛 HostError。 */
function unwrap(outcome: { ok: boolean; error: string; data: string }, what: string): unknown {
  if (!outcome.ok) throw fail("E_INTERNAL", `${what}：${outcome.error}`);
  return JSON.parse(outcome.data || "{}");
}

/** 确保本地静态服务已启动，返回根地址（`http://127.0.0.1:端口`）。 */
export async function ensurePluginServer(): Promise<string> {
  const existing = webBaseUrl();
  if (existing) return existing;
  const info = unwrap(Plugins.serve(paths.plugins), "启动插件静态服务") as { url: string };
  webBaseUrl.set(info.url);
  return info.url;
}

/** 读插件包里的 `plugin.json`：宿主只认这一个文件做索引。 */
function toDefinition(pkg: WebPackage, base: string): PluginDefinition {
  const manifest: PluginManifest & { apiVersion: string } = {
    name: pkg.name,
    description: pkg.description,
    icon: pkg.icon || "zap",
    keywords: pkg.keywords ?? [],
    form: pkg.form ?? "inline",
    window: pkg.window,
    apiVersion: "1.0",
  };
  return {
    id: pkg.id,
    manifest,
    contributes: { features: pkg.features ?? [] },
    render: (ctx) => (
      <PluginWeb
        id={pkg.id}
        base={base}
        entry={pkg.entry}
        ctx={ctx}
        label={pkg.name}
        icon={pkg.icon}
      />
    ),
  };
}

/** 扫描安装目录，重建 web 插件定义。宿主启动、安装、卸载后各调用一次。 */
export async function refreshWebPlugins(): Promise<WebPackage[]> {
  try {
    const base = await ensurePluginServer();
    const result = unwrap(Plugins.list(paths.plugins), "读取插件目录") as { items?: WebPackage[] };
    const items = (result.items ?? []).map((item) => ({
      ...item,
      entry: item.entry || "web/index.html",
      form: item.form ?? "inline",
      keywords: item.keywords ?? [],
      features: item.features ?? [],
    }));
    webPackages.set(items);
    loaderVersion.update((value) => value + 1);
    return items;
  } catch (error) {
    webNotice.set(`读取已安装插件失败：${isHostError(error) ? error.message : String(error)}`);
    return [];
  }
}

/** 定义缓存：目录 / 服务地址不变就复用同一批对象，避免每次目录查询都重建闭包。 */
let cachedDefinitions: PluginDefinition[] = [];
let cachedPackages: WebPackage[] | null = null;
let cachedBase = "";

/** 已安装插件对应的定义（交给 registry 合并）。 */
export function webDefinitions(): PluginDefinition[] {
  const base = webBaseUrl();
  const packages = webPackages();
  if (!base) return [];
  if (cachedBase === base && cachedPackages === packages) return cachedDefinitions;
  cachedBase = base;
  cachedPackages = packages;
  cachedDefinitions = packages.map((pkg) => toDefinition(pkg, base));
  return cachedDefinitions;
}

/**
 * 安装一个本地 `.nshplug` 文件。
 * @param file 包的绝对路径。
 * @returns 安装后的元数据。
 */
export async function installWebPackage(file: string): Promise<WebPackage> {
  const info = unwrap(Plugins.install(file, paths.plugins), "安装插件") as {
    id: string;
    name: string;
    version: string;
    entry: string;
  };
  const items = await refreshWebPlugins();
  webNotice.set(`已安装 ${info.name || info.id} ${info.version || ""}`.trim());
  return items.find((item) => item.id === info.id) ?? ({ ...info } as WebPackage);
}

/**
 * 从 URL 下载并安装插件包（先校验 sha256，再解包）。
 * @param url 包的下载地址。
 * @param sha256 期望的校验值；空串表示不校验。
 * @returns 安装后的元数据。
 */
export async function installWebPackageFromUrl(url: string, sha256: string): Promise<WebPackage> {
  const name = url.split("/").pop() ?? "plugin.nshplug";
  const staged = `${paths.plugins}/.download/${Date.now()}-${name}`;
  const result = unwrap(await Plugins.download(url, staged, sha256), "下载插件包") as { bytes: number };
  if (result.bytes === 0) throw fail("E_INVALID", "插件包是空文件");
  return installWebPackage(staged);
}

/**
 * 卸载一个 web 插件。目录删掉后立即从目录与搜索里消失。
 * @param id 插件 id。
 */
export async function removeWebPackage(id: string): Promise<void> {
  unwrap(Plugins.remove(paths.plugins, id), "卸载插件");
  await refreshWebPlugins();
  webNotice.set(`已卸载 ${id}`);
}
