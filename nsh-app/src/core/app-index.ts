// 软件索引：对齐 GPUI `AppIndexService` + `AppIndexStore` + `AppCatalog`。
//
// 职责划分：
//   Rust（qingqi-native 的 Apps 模块）：探查路径、扫 plist、本地化名、别名、拼音、图标与缓存；
//   TS（本文件）：装载缓存、`LIKE` 式过滤（GPUI `search_page`）、转成启动器命令、启动应用。
// 扫描策略：启动只探查（路径没变就复用缓存），用户 ⌘R 才强制重扫；重活全在后台线程。
import { signal } from "nsh";
import { Apps } from "qingqi-native";
import type { HostOutcome } from "qingqi-native";
import { recordUse } from "./catalog";
import type { LauncherCommand } from "./catalog";
import { paths } from "./paths";

/** 一条已安装应用记录（与 Rust `InstalledApp::to_json` 对应）。 */
export interface AppEntry {
  /** 显示名（优先中文本地化名）。 */
  name: string;
  /** .app 绝对路径。 */
  path: string;
  /** CFBundleIdentifier，部分应用为空。 */
  bundleId?: string;
  /** 已导出的 PNG 图标缓存路径。 */
  iconPath?: string;
  /** 搜索别名：目录名、bundle id、驼峰拆分、归一化变体。 */
  aliases: string[];
  /** 无图标时的首字占位。 */
  iconLetter: string;
  /** 显示名的拼音首字母（「微信」→ `wx`）。 */
  pinyin: string;
  /** 预计算的小写检索文本：名称 / 路径 / bundle id / 别名 / 拼音，`\n` 分隔。 */
  search: string;
}

/** 当前索引中的应用全集。冷启动先读缓存，后台刷新完成后自动替换。 */
export const appIndex = signal<AppEntry[]>([]);
/** 缓存是否已装载（即使为空也算装载完成）。 */
export const appIndexReady = signal(false);
/** 索引状态：是否正在刷新、上次刷新时间与错误。 */
export const appIndexStatus = signal<{ scanning: boolean; lastScan: number; error?: string }>({
  scanning: false,
  lastScan: 0,
});

/** 与 GPUI `PROBE_SCAN_MIN_INTERVAL_SECS` 一致：30 秒内不重复探查。 */
const PROBE_INTERVAL_MS = 30_000;
/** GPUI 的轮询节奏：后台线程写，UI 只读轻量快照。 */
const POLL_INTERVAL_MS = 300;
/** 应用命令的前缀：`app safari` / `open safari` 直接把应用顶上来。 */
const APP_PREFIXES = ["app", "open"];

let scanning = false;
let lastProbe = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let seenRevision = -1;

/**
 * 归一化查询：去掉空格 / 连字符 / 下划线 / 点 / 斜杠并转小写（GPUI `normalize_query`）。
 * @param value 原始输入。
 * @returns 归一化后的字符串。
 */
export function normalizeQuery(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[ \-_./\\]/g, "");
}

/**
 * GPUI `query_terms`：原样小写一份 + 归一化一份，两者都要命中。
 * @param value 原始查询。
 * @returns 词项数组，空查询返回空数组（表示不过滤）。
 */
function queryTerms(value: string): string[] {
  const terms: string[] = [];
  const trimmed = value.trim().toLowerCase();
  if (trimmed) terms.push(trimmed);
  const normalized = normalizeQuery(value);
  if (normalized && !terms.includes(normalized)) terms.push(normalized);
  return terms;
}

function callCached(): AppEntry[] {
  const outcome: HostOutcome = Apps.cached(paths.cache);
  if (!outcome.ok) throw new Error(`读取应用索引缓存失败：${outcome.error}`);
  try {
    return JSON.parse(outcome.data || "[]") as AppEntry[];
  } catch {
    return [];
  }
}

function apply(entries: AppEntry[]): void {
  appIndex.set(entries);
  appIndexReady.set(true);
}

/** 装载本地缓存；无缓存时得到空列表，不阻塞启动。 */
export function loadAppIndex(): void {
  try {
    apply(callCached());
  } catch {
    appIndexReady.set(true);
  }
}

/**
 * 刷新索引：Rust 先探查路径，没变化直接复用缓存；`force` 跳过探查重扫元数据与图标。
 * @param force 为 true 时强制重扫（用户按 ⌘R）。
 */
export function scanAppIndex(force = false): void {
  if (scanning) return;
  const now = Date.now();
  if (!force && now - lastProbe < PROBE_INTERVAL_MS) return;
  lastProbe = now;
  scanning = true;
  seenRevision = -1;
  appIndexStatus.update((status) => ({ ...status, scanning: true, error: undefined }));

  const started = Apps.startScan(paths.cache, force);
  if (!started.ok) {
    scanning = false;
    appIndexStatus.update((status) => ({ ...status, scanning: false, error: started.error }));
    return;
  }

  pollTimer = setInterval(() => {
    const poll = Apps.pollScan();
    if (poll.error) {
      appIndexStatus.update((status) => ({ ...status, error: poll.error }));
    }
    if (poll.revision !== seenRevision) {
      seenRevision = poll.revision;
      try {
        apply(JSON.parse(poll.data || "[]") as AppEntry[]);
        appIndexStatus.update((status) => ({ ...status, lastScan: Date.now() }));
      } catch {
        // 单轮结果损坏时等下一轮，不把索引清空。
      }
    }
    if (poll.done) {
      if (pollTimer !== null) clearInterval(pollTimer);
      pollTimer = null;
      scanning = false;
      appIndexStatus.update((status) => ({ ...status, scanning: false }));
    }
  }, POLL_INTERVAL_MS);
}

/**
 * 按 GPUI `search_page` 的方式过滤应用：每个词项都要在检索文本里出现（不分词）。
 * 命中顺序固定为 `名称小写 → 名称`，真正的相关性交给统一排序函数。
 * @param text 启动器输入。
 * @returns 过滤后的应用；空查询返回全部应用（默认页需要）。
 */
export function matchApps(text: string): AppEntry[] {
  const terms = queryTerms(text);
  const list = appIndex();
  const matched = terms.length
    ? list.filter((entry) => terms.every((term) => entry.search.toLowerCase().includes(term)))
    : [...list];
  return matched.sort((left, right) => {
    const leftName = left.name.toLowerCase();
    const rightName = right.name.toLowerCase();
    if (leftName !== rightName) return leftName < rightName ? -1 : 1;
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
  });
}

/** 应用转启动器命令：关键字与 GPUI `app_command` 一致（名称 / bundle id / 路径 / 别名 / 拼音）。 */
function appCommand(entry: AppEntry): LauncherCommand {
  const keywords = [entry.name, entry.bundleId ?? "", entry.path, ...entry.aliases];
  if (entry.pinyin) keywords.push(entry.pinyin);
  return {
    id: `app:${entry.path}`,
    pluginId: "app",
    title: entry.name,
    subtitle: entry.bundleId ?? entry.path,
    keywords,
    prefixes: APP_PREFIXES,
    kind: "app",
    usageKey: `app:${entry.path}`,
    iconPath: entry.iconPath,
    mode: "window",
    path: entry.path,
  };
}

/**
 * 取应用候选命令（尚未打分）。
 * @param text 启动器输入；空串返回全部应用。
 * @returns 命令数组。
 */
export function appCommands(text: string): LauncherCommand[] {
  return matchApps(text).map(appCommand);
}

/**
 * 打开应用并记录使用度（对齐 GPUI `AppCatalog::launch`）。
 * @param path `.app` 绝对路径。
 * @throws 启动失败时抛出带原因的 Error。
 */
export function launchApp(path: string): void {
  const outcome: HostOutcome = Apps.open(path);
  if (!outcome.ok) throw new Error(outcome.error || "无法打开应用");
  recordUse(`app:${path}`);
}

/** 仅测试用：直接注入索引，避免依赖真实系统应用目录。 */
export function setAppIndexForTest(entries: AppEntry[]): void {
  appIndex.set(entries);
  appIndexReady.set(true);
}
