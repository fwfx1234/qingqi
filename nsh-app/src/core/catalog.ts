// 命令目录与唯一排序函数：对齐旧版的 `qingqi-plugin::command` +
// `qingqi-core::plugin::PluginManager::sort_commands`。
//
// 打分（字面命中，整数分值）：
//   title 完全相同 120 / 前缀 105 / 包含 90；keyword 完全相同 100 / 包含 70；
//   subtitle 包含 45；显式前缀 `app ` 命中 130，带正文时正文分 +80，前缀再 +240。
// 排序（默认页与查询页共用同一条轴）：
//   total = keyword + (intent + clipboard_boost) × 0.25 + effective_frecency × 1.5
//   依次比较 total ↓ → kind（插件 0 → 动作 1 → 应用 2）→ 标题（码点序）。
import type { FeatureDescriptor, PluginDefinition } from "../sdk/types";
import { signal } from "nsh";
import { commandId, frecencyScore } from "./usage";

// 使用度实现已独立到 usage.ts；这里重导出保持 App / Launcher / app-index 的既有导入路径。
export { commandId, frecencyScore, loadFrecency, recordUse, frequencyReady, usageTick } from "./usage";

/** 命令种类：决定同分时的先后（对齐旧版 `CommandKind`）。 */
export type CommandKind = "plugin" | "action" | "app";

/** 同分时的种类优先级：插件 → 动作 → 应用。 */
export const KIND_PRIORITY: Record<CommandKind, number> = { plugin: 0, action: 1, app: 2 };

/** 意图（上下文命中 + 剪贴板加成）在总分里的系数。 */
export const INTENT_WEIGHT = 0.25;
/** 使用度（含时间衰减的 frecency）在总分里的系数。 */
export const USAGE_WEIGHT = 1.5;
/**
 * 插件声明的 matcher `weight`（0–1.5 量级）到关键字分值的换算系数。
 * 旧版里意图分本来就是 120 / 180 这种点数量级，乘 100 后与字面分可比。
 */
export const INTENT_SCALE = 100;

/** 输入源类型：用于上下文推荐与结果行标签。 */
export type ContextKind =
  | "text"
  | "json"
  | "url"
  | "file"
  | "image"
  | "base64"
  | "timestamp";

/**
 * 启动器的一条候选命令：应用与插件功能统一到同一形状，
 * 排序函数只认这个结构（对齐旧版 `Command`）。
 */
export interface LauncherCommand {
  /** 全局唯一 id（应用为 `app:<path>`，插件为 `<pluginId>#<featureId>`）。 */
  id: string;
  /** 所属插件 id；应用固定为 `app`。 */
  pluginId: string;
  /** 展示标题。 */
  title: string;
  /** 副标题（参与打分：包含命中 45 分）。 */
  subtitle: string;
  /** 搜索关键字（参与打分）。 */
  keywords: string[];
  /** 触发前缀，如 `json` / `app`。 */
  prefixes: string[];
  /** 种类。 */
  kind: CommandKind;
  /** 使用度记录的键。 */
  usageKey: string;
  /** 图标名（插件）。 */
  icon?: string;
  /** 应用图标缓存路径（应用）。 */
  iconPath?: string;
  /** 激活形态。 */
  mode: "inline" | "window";
  /** 插件功能的 id（激活用）。 */
  featureId?: string;
  /** 应用路径（激活用）。 */
  path?: string;
  /** 上下文推荐规则：命中输入类型时给意图分加成。 */
  recommendMatchers?: { kind?: string; regex?: string; weight?: number }[];
}

/** 上下文打分的两个分量（对齐旧版 `MatchScore`）。 */
export interface MatchScore {
  /** 字面命中分（含前缀加成）。 */
  keyword: number;
  /** 上下文推断的意图分（不含剪贴板加成）。 */
  intent: number;
}

/** 启动器当前的插件命令目录。 */
export const catalog = signal<LauncherCommand[]>([]);

/** 上一次下发的目录指纹，见 {@link rebuildCatalog}。 */
let lastCatalogSignature = "";

/* ------------------------------ 输入类型识别 ------------------------------ */

function isJsonLike(value: string): boolean {
  if (!/^\s*[\[{]/.test(value)) return false;
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null;
  } catch {
    return false;
  }
}

function isUrlLike(value: string): boolean {
  const lower = value.toLowerCase();
  return /^(https?|wss?):\/\//.test(lower) || lower.startsWith("www.");
}

function pathLike(value: string): string | null {
  const trimmed = value.trim().replace(/^["']|["']$/g, "");
  const normalized = trimmed.startsWith("file://") ? trimmed.slice("file://".length) : trimmed;
  if (!normalized) return null;
  return /^(\/|~\/|[A-Za-z]:\\|\.\.?\/)/.test(normalized) ? normalized : null;
}

const IMAGE_EXTENSIONS = new Set([
  "apng",
  "avif",
  "bmp",
  "gif",
  "heic",
  "jpeg",
  "jpg",
  "png",
  "tif",
  "tiff",
  "webp",
]);

function extensionOf(value: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(value);
  return match ? match[1].toLowerCase() : "";
}

function isImageFileLike(value: string): boolean {
  const path = pathLike(value);
  if (!path) return false;
  return IMAGE_EXTENSIONS.has(extensionOf(path));
}

function isDataImage(value: string): boolean {
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(value);
}

function isTimestampLike(value: string): boolean {
  if (!/^\d{10}$|^\d{13}$/.test(value)) return false;
  const ms = value.length === 10 ? Number(value) * 1000 : Number(value);
  return ms > 946684800000 && ms < 4102444800000;
}

function isBase64Like(value: string): boolean {
  return /^[A-Za-z0-9+/=\r\n]{16,}$/.test(value) && value.replace(/\s/g, "").length % 4 === 0;
}

/**
 * 识别输入的全部类型（顺序：text 打底，更具体的在后）。
 * 与旧版 `detect_text_context_kinds` 同构，另支持时间戳 / base64 / 图片 data URI。
 * @param text 输入框文本。
 * @returns 命中的类型数组，空输入返回空数组。
 */
export function detectKinds(text: string): ContextKind[] {
  const value = text.trim();
  if (!value) return [];
  const kinds: ContextKind[] = ["text"];
  if (isJsonLike(value)) kinds.push("json");
  if (isUrlLike(value)) kinds.push("url");
  if (pathLike(value) && extensionOf(value)) kinds.push("file");
  if (isImageFileLike(value) || isDataImage(value)) kinds.push("image");
  if (isTimestampLike(value)) kinds.push("timestamp");
  if (isBase64Like(value)) kinds.push("base64");
  return kinds;
}

/**
 * 输入的主类型：用于输入框右上角的类型标签，取最具体的一个。
 * @param text 输入框文本。
 * @returns 主类型，空输入为 `"text"`。
 */
export function detectInput(text: string): { kind: ContextKind; value: string } {
  const value = text.trim();
  const kinds = detectKinds(value);
  if (!kinds.length) return { kind: "text", value };
  const priority: ContextKind[] = ["image", "json", "url", "file", "timestamp", "base64", "text"];
  const kind = priority.find((candidate) => kinds.includes(candidate)) ?? "text";
  return { kind, value };
}

/* --------------------------------- 打分 --------------------------------- */

function scorePlain(command: LauncherCommand, query: string): number {
  if (!query) return 10;

  const title = (command.title ?? "").toLowerCase();
  if (title === query) return 120;
  if (title.startsWith(query)) return 105;
  if (title.includes(query)) return 90;

  // 插件清单来自外部包（template / nshpkg），keyword 可能是 null 或数字：只认字符串。
  for (const keyword of command.keywords) {
    if (typeof keyword !== "string") continue;
    const value = keyword.toLowerCase();
    if (!value) continue;
    if (value === query) return 100;
    if (value.includes(query)) return 70;
  }

  if (command.subtitle && command.subtitle.toLowerCase().includes(query)) return 45;
  return 0;
}

/**
 * 字面命中分：支持 `前缀 正文` 写法，`json {...}` 之类会把前缀剥离后只给正文打分。
 * @param command 候选命令。
 * @param text 原始输入。
 * @returns 命中的分值，未命中为 0（空输入固定 10）。
 */
export function scoreCommand(command: LauncherCommand, text: string): number {
  const query = text.trim().toLowerCase();
  if (!query) return 10;

  const space = query.indexOf(" ");
  const prefix = space >= 0 ? query.slice(0, space) : "";
  const body = space >= 0 ? query.slice(space + 1).trim() : query;

  if (prefix && command.prefixes.some((candidate) => candidate.toLowerCase() === prefix)) {
    if (!body) return 130;
    const base = scorePlain(command, body);
    return base > 0 ? base + 80 : 0;
  }
  return scorePlain(command, query);
}

/** 解析后的启动器上下文（对齐旧版 `LauncherContext`）。 */
export interface LauncherContext {
  /** 显式前缀（小写），未命中为 null。 */
  prefix: string | null;
  /** 去掉前缀后的正文。 */
  body: string;
  /** 正文的输入类型集合。 */
  kinds: ContextKind[];
  /** 原始输入。 */
  text: string;
}

/**
 * 按已知前缀集合解析输入：`json {"a":1}` → prefix=`json`、body=`{"a":1}`。
 * @param text 原始输入。
 * @param knownPrefixes 目录中所有命令声明的前缀。
 * @returns 解析结果，同时带上正文的输入类型。
 */
export function buildContext(text: string, knownPrefixes: string[]): LauncherContext {
  const known = new Set(knownPrefixes.map((prefix) => prefix.toLowerCase()));
  const trimmed = text.trim();
  let prefix: string | null = null;
  let body = trimmed;

  const matched = /^(\S+)\s+([\s\S]*)$/.exec(trimmed);
  if (matched && known.has(matched[1].toLowerCase())) {
    prefix = matched[1].toLowerCase();
    body = matched[2].trim();
  } else if (!matched && known.has(trimmed.toLowerCase())) {
    prefix = trimmed.toLowerCase();
    body = "";
  }

  return { prefix, body, kinds: detectKinds(body), text };
}

/**
 * 带上下文的打分：字面分 + 前缀强加成 + 意图分（matcher 命中输入类型）。
 * @param command 候选命令。
 * @param context 解析好的上下文。
 * @returns `keyword` 与 `intent` 都为零时返回 null（该命令不出现）。
 */
export function scoreWithContext(command: LauncherCommand, context: LauncherContext): MatchScore | null {
  let keyword = scoreCommand(command, context.body);
  const prefixHit =
    context.prefix !== null &&
    command.prefixes.some((candidate) => candidate.toLowerCase() === context.prefix);
  if (prefixHit) keyword += 240;

  let intent = 0;
  for (const matcher of command.recommendMatchers ?? []) {
    if (matcher.kind && context.kinds.includes(matcher.kind as ContextKind)) {
      intent += Math.round((matcher.weight ?? 0) * INTENT_SCALE);
      continue;
    }
    if (!matcher.regex) continue;
    try {
      if (new RegExp(matcher.regex, "i").test(context.text)) {
        intent += Math.round((matcher.weight ?? 0) * INTENT_SCALE);
      }
    } catch {
      // 插件写错正则不影响搜索。
    }
  }

  return keyword > 0 || intent > 0 ? { keyword, intent } : null;
}

/** 排序前的带分候选。 */
export interface ScoredCommand {
  /** 打分结果。 */
  score: MatchScore;
  /** 候选命令。 */
  command: LauncherCommand;
}

/**
 * 唯一排序函数：默认页与查询页共用。
 * @param scored 带分候选。
 * @param boost 插件级加成（剪贴板内容命中时使用，可留空）。
 * @param now 当前时间（毫秒），排序内只取一次以保证传递性。
 * @returns 排好序的命令数组。
 */
export function sortCommands(
  scored: ScoredCommand[],
  boost: Map<string, number> = new Map(),
  now = Date.now()
): LauncherCommand[] {
  const decorated = scored.map(({ score, command }) => {
    const intent = score.intent + (boost.get(command.pluginId) ?? 0);
    const frequency = frecencyScore(command.usageKey, now);
    return {
      total: score.keyword + intent * INTENT_WEIGHT + frequency * USAGE_WEIGHT,
      priority: KIND_PRIORITY[command.kind],
      command,
    };
  });
  decorated.sort(
    (left, right) =>
      right.total - left.total ||
      left.priority - right.priority ||
      (left.command.title < right.command.title ? -1 : left.command.title > right.command.title ? 1 : 0)
  );
  return decorated.map((item) => item.command);
}

/* -------------------------------- 目录构建 -------------------------------- */

function modeOf(form: string | undefined): "inline" | "window" {
  return form === "window" ? "window" : "inline";
}

function featureCommand(
  def: PluginDefinition,
  feature: FeatureDescriptor,
  manifestKeywords: string[]
): LauncherCommand {
  const prefixes = def.manifest.prefixes ?? [];
  // 旧版只把 manifest 的 keywords 当作插件命令的关键字；这里再补上功能自身的标题 /
  // 说明 / 关键字 / 精确命令，保证 features 一等公民的检索能力不退化。
  const keywords = [
    feature.title,
    feature.description ?? "",
    ...(feature.keywords ?? []),
    ...(feature.cmds ?? []),
    ...manifestKeywords,
    ...prefixes,
  ];
  return {
    id: commandId(def.id, feature.id),
    pluginId: def.id,
    title: feature.title || def.manifest.name,
    subtitle: feature.description ?? def.manifest.description ?? "",
    keywords,
    prefixes,
    kind: feature.id === "open" ? "plugin" : "action",
    usageKey: commandId(def.id, feature.id),
    icon: def.manifest.icon,
    mode: modeOf(def.manifest.form),
    featureId: feature.id,
    recommendMatchers: feature.recommendMatchers,
  };
}

/**
 * 目录指纹：只包含「会改变展示或行为」的字段。
 * 使用度、意图分都会随时间变，但不属于目录内容，不该触发重建。
 * @param entries 待下发的目录。
 * @returns 指纹字符串。
 */
function catalogSignature(entries: LauncherCommand[]): string {
  return entries
    .map((entry) => `${entry.id}|${entry.title}|${entry.subtitle}|${entry.kind}|${entry.mode}|${entry.icon ?? ""}`)
    .join("\n");
}

/**
 * 重建插件命令目录；不执行任何插件代码，只读静态清单。
 *
 * 启动期 `boot()`、注册表变化、`registerFeatures` / `descriptors` 钩子会连续调用多次，
 * 每次都 `catalog.set(新数组)` 会让搜索结果整体重排一次（首屏几百行白算）。
 * 内容没变就直接返回，指纹一致时不通知下游。
 *
 * @param definitions 已注册的插件定义。
 * @param enabled 插件是否启用（禁用 / 卸载即从目录移除）。
 */
export function rebuildCatalog(definitions: PluginDefinition[], enabled: (id: string) => boolean): void {
  const entries: LauncherCommand[] = [];
  for (const def of definitions) {
    if (!enabled(def.id)) continue;
    const form = def.manifest.form ?? "inline";
    if (form === "background") continue;
    const manifestKeywords = [
      def.manifest.name,
      def.manifest.description ?? "",
      ...(def.manifest.keywords ?? []),
    ];
    const features = def.contributes?.features ?? [];
    if (!features.length) {
      entries.push({
        id: commandId(def.id, "open"),
        pluginId: def.id,
        title: def.manifest.name,
        subtitle: def.manifest.description ?? "",
        keywords: [...manifestKeywords, ...(def.manifest.prefixes ?? [])],
        prefixes: def.manifest.prefixes ?? [],
        kind: "plugin",
        usageKey: commandId(def.id, "open"),
        icon: def.manifest.icon,
        mode: modeOf(def.manifest.form),
        featureId: "open",
      });
      continue;
    }
    for (const feature of features) entries.push(featureCommand(def, feature, manifestKeywords));
  }
  const signature = catalogSignature(entries);
  if (signature === lastCatalogSignature) return;
  lastCatalogSignature = signature;
  catalog.set(entries);
}