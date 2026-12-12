// 插件索引（Release 上的 `plugins.json`）：列出可安装的官方插件并逐个下载安装。
//
// 索引与插件包放在同一个 GitHub Release 上，宿主只认这一个地址：
//   https://github.com/<owner>/<repo>/releases/latest/download/plugins.json
// 换源只需改 `INDEX_URL` 或调用 `loadPluginIndex(url)`。
import * as fsp from "fs/promises";
import { signal } from "nsh";
import { PackagePlugins } from "qingqi-native";
import { paths } from "./paths";
import { installPackageFromUrl, installedPackages } from "./packages";

/** 插件索引的一条记录（与 scripts/build-nshpkg.mjs 写出的字段一致）。 */
export interface PluginIndexEntry {
  /** 插件 id。 */
  id: string;
  /** 显示名。 */
  name: string;
  /** 版本号。 */
  version: string;
  /** 要求的最低宿主版本。 */
  minHost: string;
  /** 一句话说明。 */
  description: string;
  /** 图标名。 */
  icon: string;
  /** 包大小（字节）。 */
  size: number;
  /** 包的 sha256，安装前校验。 */
  sha256: string;
  /** 包文件名，与索引同目录。 */
  file: string;
}

/** 官方索引默认地址；换成自己的 fork 时改这里。 */
export const INDEX_URL = "https://github.com/fwfx1234/qingqi/releases/latest/download/plugins.json";

/** 索引内容。 */
export const pluginIndex = signal<PluginIndexEntry[]>([]);
/** 索引地址（可在界面上改）。 */
export const pluginIndexUrl = signal(INDEX_URL);
/** 最近一次拉取/安装的说明。 */
export const indexNotice = signal("");
/** 是否正在拉取索引。 */
export const indexLoading = signal(false);

/** 把 URL 的最后一段去掉，得到同目录前缀。 */
function baseOf(url: string): string {
  const cut = url.lastIndexOf("/");
  return cut <= 0 ? url : url.slice(0, cut);
}

/** 已安装插件 id 集合，用于在列表里标「已安装」。 */
export function installedIds(): Set<string> {
  return new Set(installedPackages().map((pkg) => pkg.id));
}

/**
 * 拉取插件索引。
 * @param url 索引地址；缺省用界面上的当前地址。
 * @returns 索引条目。
 */
export async function loadPluginIndex(url?: string): Promise<PluginIndexEntry[]> {
  const source = (url ?? pluginIndexUrl()).trim();
  if (!source) {
    indexNotice.set("索引地址为空");
    return [];
  }
  pluginIndexUrl.set(source);
  indexLoading.set(true);
  indexNotice.set("正在拉取插件索引…");
  const staged = `${paths.temp}/qingqi-plugins-index-${Date.now()}.json`;
  try {
    const outcome = await PackagePlugins.download(source, staged, "");
    if (!outcome.ok) throw new Error(outcome.error);
    const text = new TextDecoder().decode(await fsp.readFile(staged));
    const parsed = JSON.parse(text) as { plugins?: PluginIndexEntry[] };
    const items = (parsed.plugins ?? []).filter((item) => item && item.id && item.file);
    pluginIndex.set(items);
    indexNotice.set(items.length ? `索引里 ${items.length} 个插件` : "索引里没有插件");
    return items;
  } catch (error) {
    indexNotice.set(`拉取索引失败：${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    await fsp.unlink(staged).catch(() => {});
    indexLoading.set(false);
  }
}

/**
 * 从索引安装一个插件（下载 + sha256 校验 + 解包）。
 * @param entry 索引条目。
 * @returns 安装后的说明文本。
 */
export async function installFromIndex(entry: PluginIndexEntry): Promise<string> {
  const url = `${baseOf(pluginIndexUrl())}/${entry.file}`;
  indexNotice.set(`正在下载 ${entry.name} ${entry.version}…`);
  try {
    await installPackageFromUrl(url, entry.sha256);
    indexNotice.set(`已安装 ${entry.name} ${entry.version}`);
    return indexNotice();
  } catch (error) {
    indexNotice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    return indexNotice();
  }
}
