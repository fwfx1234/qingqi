// nshpkg 安装目录、注册表与下载入口。
import { PackagePlugins } from "qingqi-native";
import { signal } from "nsh";
import * as fs from "fs/promises";
import type { FeatureDescriptor, PluginDefinition, PluginManifest } from "../sdk/types";
import { isHostError } from "../sdk/errors";
import { prefs } from "./prefs";
import { PluginPackage } from "../host/PluginPackage";
import { paths } from "./paths";
import { closePlugin, unloadPluginSession } from "./runtime";

export interface InstalledPackage {
  id: string;
  version: string;
  build: number;
  sha256: string;
  manifest: PluginManifest & { apiVersion: string };
  features: FeatureDescriptor[];
}

/** 一次安装里单个包的失败记录；其余包仍会继续安装。 */
export interface PackageInstallFailure {
  /** 失败包的绝对路径。 */
  file: string;
  /** 面向用户的失败原因。 */
  error: string;
}

/** 选择文件或文件夹后的一次安装结果。 */
export interface PackageInstallBatch {
  /** 安装成功的包。 */
  installed: InstalledPackage[];
  /** 安装失败的包。 */
  failed: PackageInstallFailure[];
}

export const installedPackages = signal<InstalledPackage[]>([]);
export const packageNotice = signal("");
export const packageVersion = signal(0);

function unwrap<T>(outcome: { ok: boolean; error: string; data: string }): T {
  if (!outcome.ok) throw new Error(outcome.error);
  return JSON.parse(outcome.data || "{}");
}

export async function refreshPackages(): Promise<InstalledPackage[]> {
  try {
    const { items = [] } = unwrap<{ items: InstalledPackage[] }>(PackagePlugins.list(paths.plugins));
    installedPackages.set(items);
    packageVersion.update((value) => value + 1);
    return items;
  } catch (error) {
    packageNotice.set(`读取已安装插件失败：${isHostError(error) ? error.message : String(error)}`);
    throw error;
  }
}

let cachedPackages: InstalledPackage[] | null = null;
let cachedDefinitions: PluginDefinition[] = [];

export function packageDefinitions(): PluginDefinition[] {
  const packages = installedPackages();
  if (cachedPackages === packages) return cachedDefinitions;
  cachedPackages = packages;
  cachedDefinitions = packages.map((pkg) => ({
    id: pkg.id,
    manifest: pkg.manifest,
    contributes: { features: pkg.features ?? [] },
    render: (ctx) => <PluginPackage id={pkg.id} ctx={ctx} />,
  }));
  return cachedDefinitions;
}

export async function installPackage(file: string): Promise<InstalledPackage> {
  const metadata = unwrap<InstalledPackage>(await PackagePlugins.install(file, paths.plugins, prefs().verifyPluginSignatures));
  // 更新后关闭旧引擎，下一次打开使用新包。
  closePlugin(metadata.id);
  await unloadPluginSession(metadata.id);
  const packages = await refreshPackages();
  const installed = packages.find((pkg) => pkg.id === metadata.id);
  if (!installed) throw new Error("安装成功后未找到插件记录");
  packageNotice.set(`已安装 ${installed.manifest.name} ${installed.version}`);
  return installed;
}

/** 系统选择器允许选什么：单个包、文件夹，或两者都行。 */
export type PackagePickKind = "any" | "file" | "folder";

/**
 * 选择一个本地插件包或文件夹。文件夹由原生侧递归找出全部 `.nshpkg`。
 *
 * @param kind `"file"` 只选 `.nshpkg`，`"folder"` 只选文件夹，默认两者皆可。
 * @returns 选中的绝对路径；用户取消时为空串。
 */
export async function pickPackagePath(kind: PackagePickKind = "any"): Promise<string> {
  const picked = unwrap<{ path: string }>(await PackagePlugins.pickPath(kind));
  return picked.path;
}

/**
 * 安装一个本地 `.nshpkg`，或文件夹里的全部 `.nshpkg`。
 *
 * 单个包失败不阻断其余包；返回逐条结果，由调用方决定怎么提示。
 *
 * @param path 插件包文件或装包文件夹的绝对路径。
 * @returns 本次安装成功与失败的包。
 */
export async function installPackagePath(path: string): Promise<PackageInstallBatch> {
  const result = unwrap<PackageInstallBatch>(
    await PackagePlugins.installPath(path, paths.plugins, prefs().verifyPluginSignatures)
  );
  // 包可能覆盖同 id 的旧版本：先关掉旧引擎，下一次打开才会用新包。
  for (const pkg of result.installed) {
    closePlugin(pkg.id);
    await unloadPluginSession(pkg.id);
  }
  await refreshPackages();
  if (result.installed.length) {
    const names = result.installed.map((pkg) => pkg.manifest.name).join("、");
    packageNotice.set(`已安装 ${names}`);
  }
  return result;
}

export async function installPackageFromUrl(url: string, sha256: string): Promise<InstalledPackage> {
  const staged = `${paths.plugins}/.download/${Date.now()}-${Math.random().toString(36).slice(2)}.nshpkg`;
  try {
    const result = unwrap<{ bytes: number }>(await PackagePlugins.download(url, staged, sha256));
    if (!result.bytes) throw new Error("插件包是空文件");
    return await installPackage(staged);
  } finally {
    await fs.unlink(staged).catch(() => {});
  }
}

export async function removePackage(id: string): Promise<void> {
  closePlugin(id);
  await unloadPluginSession(id);
  unwrap(PackagePlugins.remove(paths.plugins, id));
  await refreshPackages();
  packageNotice.set(`已卸载 ${id}`);
}
