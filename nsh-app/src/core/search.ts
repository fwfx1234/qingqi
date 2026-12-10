// 启动器结果：应用候选 + 插件候选 → 同一套打分 → 唯一排序函数。
// 逐行对齐 GPUI `Launcher::build_default_results` / `query_commands`：
//   默认页：全部候选零分，交给 sortCommands（使用度 → 种类 → 标题）；
//   查询页：应用先按 LIKE 过滤，插件全量参与，再按上下文打分后排序。
import { appCommands } from "./app-index";
import { buildContext, catalog, scoreWithContext, sortCommands } from "./catalog";
import type { LauncherCommand, ScoredCommand } from "./catalog";

function dedupe(commands: LauncherCommand[]): LauncherCommand[] {
  const seen = new Set<string>();
  const result: LauncherCommand[] = [];
  for (const command of commands) {
    if (seen.has(command.id)) continue;
    seen.add(command.id);
    result.push(command);
  }
  return result;
}

/**
 * 默认页候选：全部应用 + 全部插件功能，零分排序。
 * @returns 按「使用度 → 种类 → 标题」排好的命令。
 */
export function defaultResults(): LauncherCommand[] {
  const candidates = dedupe([...appCommands(""), ...catalog()]);
  const scored: ScoredCommand[] = candidates.map((command) => ({
    score: { keyword: 0, intent: 0 },
    command,
  }));
  return sortCommands(scored);
}

/**
 * 查询页候选：应用按 LIKE 预过滤，插件全量参与评分与排序。
 * @param text 启动器输入；空白输入返回 {@link defaultResults}。
 * @returns 排好序的命令（UI 只负责裁剪可见行数）。
 */
export function searchResults(text: string): LauncherCommand[] {
  if (!text.trim()) return defaultResults();

  const candidates = dedupe([...appCommands(text), ...catalog()]);
  const knownPrefixes = candidates.flatMap((command) => command.prefixes);
  const context = buildContext(text, knownPrefixes);

  const scored: ScoredCommand[] = [];
  for (const command of candidates) {
    const score = scoreWithContext(command, context);
    if (score) scored.push({ score, command });
  }
  return sortCommands(scored);
}
