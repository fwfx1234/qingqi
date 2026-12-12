// 下载管理器的纯展示逻辑：筛选分类、字节/速度/进度格式化与任务行文案。
// 只做计算，不碰 signal / IO，视图与模型都可以直接引用，也便于单独测试。
import type { DownloadTask } from "../../src/sdk/types";

/** 四态筛选项。 */
export type Filter = "全部" | "进行中" | "已完成" | "失败";

/** 筛选项顺序即筛选行展示顺序。 */
export const FILTERS: Filter[] = ["全部", "进行中", "已完成", "失败"];

/** 字节数 → `1.8 GB` 这种。 */
export function humanSize(bytes: number): string {
  if (!bytes || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

/** 速度 → `4.2 MB/s · 剩 2 分`。 */
export function speedLine(task: DownloadTask): string {
  if (task.status === "done") return "已完成";
  if (task.status === "failed") return task.error ? `失败：${task.error}` : "失败";
  if (task.status === "paused") return "已暂停";
  if (task.status === "queued") return "排队中";
  if (!task.speed) return "连接中…";
  const perSec = humanSize(task.speed);
  const left = task.total > 0 ? (task.total - task.received) / (task.speed || 1) : 0;
  const remain = left > 0
    ? left >= 60
      ? `剩 ${Math.ceil(left / 60)} 分`
      : `剩 ${Math.ceil(left)} 秒`
    : "";
  return `${perSec}/s${remain ? `  ·  ${remain}` : ""}`;
}

/** 下载进度百分比；总大小未知时只有已完成算 100。 */
export function percent(task: DownloadTask): number {
  if (task.total > 0) return Math.min(100, Math.round((task.received / task.total) * 100));
  return task.status === "done" ? 100 : 0;
}

/** 已接收 / 总大小文案。 */
export function sizeLine(task: DownloadTask): string {
  const total = task.total > 0 ? humanSize(task.total) : "大小未知";
  if (task.status === "done") return humanSize(task.received);
  if (task.status === "queued") return total;
  return `${humanSize(task.received)} / ${total}`;
}

/** 任务是否命中某个筛选项。 */
export function matches(task: DownloadTask, filter: Filter): boolean {
  if (filter === "全部") return true;
  if (filter === "进行中") return task.status === "downloading" || task.status === "queued";
  if (filter === "已完成") return task.status === "done";
  return task.status === "failed";
}

/** 任务来自哪个站。 */
export function hostOf(task: DownloadTask): string {
  try {
    return new URL(task.url).host;
  } catch {
    return task.url.slice(0, 32);
  }
}

/** 任务行右侧动作文案。 */
export function actionLabel(task: DownloadTask): string {
  if (task.status === "downloading") return "暂停";
  if (task.status === "paused") return "继续";
  if (task.status === "queued") return "开始";
  if (task.status === "done") return "打开目录";
  return "重试";
}
