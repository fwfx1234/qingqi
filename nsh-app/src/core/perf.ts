// 外置插件唤起性能埋点：把一次「输入 ↵ → 页面 ready」拆成阶段耗时，
// 同时写到 `<data>/qingqi/logs/perf.log` 与宿主日志（nsh test 可在 host 日志里 grep `[perf]`）。
//
// 设计取舍：
// - 只观测、不改变行为；耗时都是 `performance.now()` 差值，不受系统时钟调整影响。
// - 落盘串行化（nsh 的 fs 没有 appendFile，读-拼-写要排队，否则并发唤起会互相覆盖）。
// - 单文件有界（128 KB），滚动保留最近一段，避免长期运行无限增长。
// - 埋点失败一律吞掉，绝不影响插件打开。
import * as fsp from "fs/promises";
import { paths } from "./paths";

/** 日志单文件上限：超过就只留最后一段。 */
const LOG_LIMIT = 128 * 1024;

/** 一次唤起的累积轨迹。 */
interface OpenTrace {
  /** 插件 id。 */
  pluginId: string;
  /** 命令 id。 */
  featureId: string;
  /** 起点（`performance.now()`）。 */
  t0: number;
  /** 阶段点：名称 + 相对 t0 的毫秒数。 */
  marks: Array<{ name: string; at: number; note?: string }>;
}

/** 当前进行中的唤起，按插件 id 索引（内联同时只有一个；多开独立窗口会互相覆盖，可接受）。 */
const traces = new Map<string, OpenTrace>();

/** 串行化日志写：避免并发唤起时读-拼-写互相覆盖。 */
let writeChain: Promise<void> = Promise.resolve();

/**
 * 追加一行性能日志（先输出宿主日志，再异步落盘）。
 * @param line 已格式化好的单行日志。
 */
function emit(line: string): void {
  console.log(`[perf] ${line}`);
  writeChain = writeChain.then(async () => {
    const logPath = `${paths.logs}/perf.log`;
    await fsp.mkdir(paths.logs, { recursive: true }).catch(() => {});
    const previous = await fsp.readFile(logPath, "utf8").catch(() => "");
    const kept = previous.length > LOG_LIMIT ? previous.slice(-LOG_LIMIT) : previous;
    await fsp.writeFile(logPath, `${kept}${line}\n`).catch(() => {});
  });
}

/**
 * 开始一次插件唤起。重复调用同一插件会重置轨迹（以上次未结束的丢弃）。
 * @param pluginId 插件 id。
 * @param featureId 命令 id。
 */
export function beginOpen(pluginId: string, featureId: string): void {
  traces.set(pluginId, { pluginId, featureId, t0: performance.now(), marks: [] });
}

/**
 * 记录一个阶段点；没有进行中的轨迹时静默忽略。
 * @param pluginId 插件 id。
 * @param name 阶段名（如 `session` / `server` / `onload` / `ready`）。
 * @param note 可选备注（如 `cold` / `warm` / `fallback`）。
 */
export function markOpen(pluginId: string, name: string, note?: string): void {
  const trace = traces.get(pluginId);
  if (!trace) return;
  trace.marks.push({ name, at: performance.now() - trace.t0, note });
}

/**
 * 结束一次唤起：算出各阶段耗时与总耗时，输出一行日志并清理轨迹。
 * @param pluginId 插件 id。
 * @param outcome 结果标记（`ready` / `fallback` / `error`）。
 * @param note 可选的失败原因等补充信息。
 */
export function finishOpen(pluginId: string, outcome: string, note?: string): void {
  const trace = traces.get(pluginId);
  if (!trace) return;
  traces.delete(pluginId);
  const total = performance.now() - trace.t0;
  const segments = trace.marks.map((mark, index) => {
    const previous = index === 0 ? 0 : trace.marks[index - 1].at;
    const delta = Math.max(0, mark.at - previous);
    const suffix = mark.note ? `(${mark.note})` : "";
    return `${index === 0 ? "" : `${trace.marks[index - 1].name}→`}${mark.name}${suffix}=${delta.toFixed(1)}ms`;
  });
  const line = [
    new Date().toISOString(),
    `${trace.pluginId}/${trace.featureId}`,
    `outcome=${outcome}`,
    `total=${total.toFixed(1)}ms`,
    ...segments,
    ...(note ? [`note=${note}`] : []),
  ].join("  ");
  emit(line);
}

/** 读取最近的性能日志（诊断页 / 测试用）。 */
export async function readPerfLog(): Promise<string> {
  return fsp.readFile(`${paths.logs}/perf.log`, "utf8").catch(() => "");
}
