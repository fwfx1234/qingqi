// 插件索引（Release 上的 `plugins.json`）：列出可安装的官方插件并逐个下载安装。
//
// 工作台提供 GitHub / Gitee 两个渠道，各自记住自己的索引地址：
//   GitHub 直接下载 `releases/latest/download/plugins.json`；
//   Gitee 没有 latest/download 简写，默认走 API
//   `https://gitee.com/api/v5/repos/<owner>/<repo>/releases/latest`，
//   从最新 Release 的附件里找到 `plugins.json`，包也从这个附件所在目录下载。
// 两个地址都能在工作台里改；换源不需要改代码。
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

/** 下载渠道。 */
export type PluginIndexChannel = "github" | "gitee";

/** GitHub Release 索引默认地址。 */
export const GITHUB_INDEX_URL = "https://github.com/fwfx1234/qingqi/releases/latest/download/plugins.json";
/** Gitee 最新 Release 的 API 地址；解析出的附件才是索引文件。 */
export const GITEE_INDEX_URL = "https://gitee.com/api/v5/repos/fwfx1234/qingqi/releases/latest";
/** 兼容旧调用方：默认仍是 GitHub 渠道。 */
export const INDEX_URL = GITHUB_INDEX_URL;

/** 工作台渠道选项。 */
export const INDEX_CHANNELS: { value: PluginIndexChannel; label: string }[] = [
  { value: "github", label: "GitHub" },
  { value: "gitee", label: "Gitee" },
];

/** 当前渠道。 */
export const indexChannel = signal<PluginIndexChannel>("github");
/** 每个渠道自己的索引地址（界面上改的地址只落到当前渠道）。 */
export const indexUrls = signal<Record<PluginIndexChannel, string>>({
  github: GITHUB_INDEX_URL,
  gitee: GITEE_INDEX_URL,
});

/** 索引内容。 */
export const pluginIndex = signal<PluginIndexEntry[]>([]);
/** 当前渠道的索引地址（可在界面上改）。 */
export const pluginIndexUrl = signal(GITHUB_INDEX_URL);
/** 索引文件实际所在目录：Gitee 渠道下由 API 解析出的附件地址算得。 */
export const pluginIndexBase = signal(baseOf(GITHUB_INDEX_URL));
/** 最近一次拉取/安装的说明。 */
export const indexNotice = signal("");
/** 是否正在拉取索引。 */
export const indexLoading = signal(false);

/**
 * 切换下载渠道：套用该渠道上次填写的地址，清空上一个渠道的列表。
 * 调用方负责随后重新拉取索引。
 * @param channel 目标渠道。
 */
export function setIndexChannel(channel: PluginIndexChannel): void {
  if (channel === indexChannel()) return;
  indexChannel.set(channel);
  pluginIndexUrl.set(indexUrls()[channel]);
  pluginIndex.set([]);
  indexNotice.set(`已切换到 ${channel === "gitee" ? "Gitee" : "GitHub"}，点「拉取」获取插件列表`);
}

/**
 * 修改当前渠道的索引地址。
 * @param url 新的索引地址。
 */
export function setIndexUrl(url: string): void {
  const value = url.trim();
  pluginIndexUrl.set(value);
  indexUrls.update((urls) => ({ ...urls, [indexChannel()]: value }));
}

/**
 * Gitee 的 API 只给元数据，需要把 `plugins.json` 附件换成真实下载地址。
 * 其它地址（包括用户直接填的 Gitee 附件链接）原样返回。
 * @param source 索引地址。
 * @returns 真正可下载的索引 URL。
 */
async function resolveIndexUrl(source: string): Promise<string> {
  if (!/^https:\/\/gitee\.com\/api\/v5\/repos\/[^/]+\/[^/]+\/releases\/latest(?:[?#]|$)/.test(source)) {
    return source;
  }
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Gitee API 返回 ${response.status}`);
  const release = (await response.json()) as {
    assets?: { name?: string; browser_download_url?: string }[];
  };
  const asset = release.assets?.find((item) => item.name === "plugins.json");
  if (!asset?.browser_download_url) throw new Error("最新 Release 没有 plugins.json 附件");
  return asset.browser_download_url;
}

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
  setIndexUrl(source);
  indexLoading.set(true);
  indexNotice.set("正在拉取插件索引…");
  const staged = `${paths.temp}/qingqi-plugins-index-${Date.now()}.json`;
  try {
    const indexUrl = await resolveIndexUrl(source);
    const outcome = await PackagePlugins.download(indexUrl, staged, "");
    if (!outcome.ok) throw new Error(outcome.error);
    const text = new TextDecoder().decode(await fsp.readFile(staged));
    const parsed = JSON.parse(text) as { plugins?: PluginIndexEntry[] };
    const items = (parsed.plugins ?? []).filter((item) => item && item.id && item.file);
    pluginIndex.set(items);
    // 包地址必须跟索引附件同目录；Gitee API 地址不能用来拼包路径。
    pluginIndexBase.set(baseOf(indexUrl));
    indexNotice.set(items.length ? `${indexChannel() === "gitee" ? "Gitee" : "GitHub"} 索引里 ${items.length} 个插件` : "索引里没有插件");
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
  const url = `${pluginIndexBase() || baseOf(pluginIndexUrl())}/${entry.file}`;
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
