// 执行错误通道（设计稿 19）：插件打开 / 渲染失败时，不静默、不白屏——
// 把失败原因收在这里，启动器就地展开错误条，并支持「↵ 重试 / ⇧⌘C 复制详情 / ⌘O 打开日志」。
//
// 对齐 GPUI `launcher.rs` 的 `ExecutionError`：`subject` 是插件显示名，`reason` 只放一行，
// 完整堆栈写进 `<data>/qingqi/logs/errors.log`（日志目录由 ⌘O 打开）。
import { signal } from "nsh";
import * as fsp from "fs/promises";
import { Host } from "qingqi-native";
import { paths } from "./paths";

/** 一次插件执行失败：足够画错误条，也足够重试。 */
export interface ExecutionFailure {
  /** 插件显示名，标题渲染成「<subject> 执行失败」。 */
  subject: string;
  /** 一行原因（不贴堆栈）。 */
  reason: string;
  /** 复制详情用的完整文本。 */
  detail: string;
  /** 日志文件绝对路径。 */
  logPath: string;
  /** 重试动作：重新打开同一个插件。 */
  retry: () => void;
}

/** 当前错误；`null` 表示结果列表正常。 */
export const executionFailure = signal<ExecutionFailure | null>(null);

/** 日志单文件上限：超过就滚一次，避免无限增长。 */
const LOG_LIMIT = 256 * 1024;

/** 清掉错误（重新搜索、重试成功、切换命令面板时调用）。 */
export function clearExecutionFailure(): void {
  if (executionFailure()) executionFailure.set(null);
}

/**
 * 把任意抛出物转成一行可读原因。
 * @param error 抛出物（Error / 字符串 / 宿主错误对象都见过）。
 * @returns 一行原因，最长 160 字。
 */
export function reasonOf(error: unknown): string {
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; code?: unknown };
    const message = typeof record.message === "string" ? record.message : "";
    if (message) return message.slice(0, 160);
    if (typeof record.code === "string") return `${record.code}`;
  }
  if (typeof error === "string" && error.trim()) return error.trim().slice(0, 160);
  return "未知错误";
}

/** 堆栈只进日志，不上界面。 */
function stackOf(error: unknown): string {
  const stack = (error as { stack?: unknown } | null)?.stack;
  return typeof stack === "string" ? stack : "";
}

/** 追加一段日志：读旧内容 → 拼接 → 写回（nsh 的 fs 没有 appendFile）。 */
async function appendLog(text: string): Promise<string> {
  const logPath = `${paths.logs}/errors.log`;
  await fsp.mkdir(paths.logs, { recursive: true }).catch(() => {});
  const previous = await fsp.readFile(logPath, "utf8").catch(() => "");
  // 太长就只留最后一段，保证单文件有界。
  const kept = previous.length > LOG_LIMIT ? previous.slice(-LOG_LIMIT) : previous;
  await fsp.writeFile(logPath, `${kept}${text}`).catch(() => {});
  return logPath;
}

/**
 * 上报一次插件执行失败。界面更新延到下一轮事件循环：
 * 调用点常在渲染过程中，直接写信号会打断这一帧。
 * @param subject 插件显示名（没有插件时给命令名）。
 * @param error 抛出物。
 * @param retry 重试动作。
 * @param hint 可选的补充原因（例如「端口 8899 已被占用」）。
 */
export function reportExecutionFailure(subject: string, error: unknown, retry: () => void, hint?: string): void {
  const reason = hint || reasonOf(error);
  const detail = `${new Date().toISOString()} ${subject} 执行失败\n原因：${reason}${
    stackOf(error) ? `\n${stackOf(error)}` : ""
  }\n\n`;
  void appendLog(detail).then((logPath) => {
    setTimeout(() => executionFailure.set({ subject, reason, detail: detail.trim(), logPath, retry }), 0);
  });
}

/** 输出给用户复制的详情文本（对齐 GPUI `copy_error_details`）。 */
export function failureClipboardText(failure: ExecutionFailure): string {
  return `${failure.subject} 执行失败\n${failure.reason}\n详情已写入日志`;
}

/** ⌘O 打开的目录：有日志就定位到文件，没有就打开日志目录。 */
export async function openLogsDir(failure?: ExecutionFailure | null): Promise<void> {
  const logPath = failure?.logPath ?? `${paths.logs}/errors.log`;
  await fsp.mkdir(paths.logs, { recursive: true }).catch(() => {});
  // `open -R` 定位文件；文件不存在时退化成打开目录本身。
  if (await fsp.exists(logPath).catch(() => false)) Host.reveal(logPath);
  else Host.open(paths.logs);
}

/** 崩溃日志入口给「开发诊断」页用：读最近一次内容。 */
export async function readErrorLog(): Promise<string> {
  return fsp.readFile(`${paths.logs}/errors.log`, "utf8").catch(() => "");
}
