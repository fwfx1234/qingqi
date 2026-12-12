// 下载引擎：任务队列、并发控制、夜间计划、断点续传。
// 真正的网络传输在 Rust `Http.downloadStart`，本模块维护任务快照并广播进度。
import { signal } from "nsh";
import { Host, Http } from "qingqi-native";
import { paths } from "../paths";
import { prefs } from "../prefs";
import type { DownloadTask } from "../../sdk/types";
import { emit } from "./events";

const tasks = new Map<string, DownloadTask>();
/** 已结束任务只保留最近 100 条，长时间挂机时任务快照不会一直涨。 */
const MAX_FINISHED_TASKS = 100;
export const downloadVersion = signal(0);

function pruneFinishedTasks(): void {
  const finished = [...tasks.values()]
    .filter((task) => task.status === "done" || task.status === "failed" || task.status === "paused")
    .sort((a, b) => a.createdAt - b.createdAt);
  for (let i = 0; i < finished.length - MAX_FINISHED_TASKS; i += 1) tasks.delete(finished[i].id);
}

function bumpDownloads() {
  downloadVersion.update((n) => n + 1);
}

function taskName(url: string): string {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : parsed.host;
  } catch {
    return url.slice(0, 40);
  }
}

/**
 * 用 Rust 推送的任务 JSON 更新本地快照并广播进度事件。
 * @param task 本地任务对象（原地更新）。
 * @param raw Rust 回传的 JSON 字符串。
 */
function applyProgress(task: DownloadTask, raw: string): void {
  try {
    const state = JSON.parse(raw) as Partial<DownloadTask>;
    const createdAt = task.createdAt;
    Object.assign(task, state, { createdAt });
    emit({ type: "download.progress", payload: { ...task } });
    bumpDownloads();
  } catch {
    // 回调数据异常不影响任务状态。
  }
}

/** 计划任务是否允许现在开工：夜间窗口 22:00–06:00，其余时段保持排队。 */
function scheduleAllowsNow(): boolean {
  if (prefs().downloadSchedule !== "夜间 22:00 – 06:00") return true;
  const hour = new Date().getHours();
  return hour >= 22 || hour < 6;
}

/** 全局请求头：`Key: Value` 一行一条，空行与不含冒号的行忽略。 */
function headerMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of prefs().downloadHeaders.split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index <= 0) continue;
    out[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  return out;
}

/**
 * 组装一次下载的运行时参数（设计稿 s09b）：请求头、代理、限速、续传。
 * @returns 交给 Rust `Http.downloadStart` 的 JSON 字符串。
 */
function downloadOptions(): string {
  return JSON.stringify({
    headers: headerMap(),
    proxy: prefs().downloadProxy,
    speedLimit: prefs().downloadSpeedLimit > 0 ? prefs().downloadSpeedLimit * 1024 * 1024 : 0,
    resume: true,
  });
}

/** 保存目录允许写 `~/x`：展开成绝对路径（Rust 侧只收绝对路径）。 */
function expandDir(dir: string): string {
  const trimmed = dir.trim();
  if (!trimmed) return paths.downloads;
  if (trimmed === "~") return paths.home;
  if (trimmed.startsWith("~/")) return `${paths.home}${trimmed.slice(1)}`;
  return trimmed;
}

/** 正在下载的任务数：用来守住并发上限。 */
function activeDownloads(): number {
  return [...tasks.values()].filter((task) => task.status === "downloading").length;
}

export const downloadEngine = {
  async add(opts: { url: string; dir?: string; name?: string; priority?: "高" | "普通" | "低" }): Promise<DownloadTask> {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const name = opts.name ?? taskName(opts.url);
    const dir = expandDir(opts.dir ?? prefs().downloadDir ?? paths.downloads);
    const task: DownloadTask = {
      id,
      url: opts.url,
      file: `${dir}/${name}`,
      name,
      total: 0,
      received: 0,
      status: "queued",
      speed: 0,
      priority: opts.priority ?? prefs().downloadPriority,
      createdAt: Date.now(),
    };
    tasks.set(id, task);
    pruneFinishedTasks();
    bumpDownloads();
    return { ...task };
  },

  async start(id: string): Promise<void> {
    const task = tasks.get(id);
    if (!task || task.status === "downloading") return;
    // 计划任务：不在夜间窗口就保持排队，界面显示「到点自动开始」。
    if (!scheduleAllowsNow()) {
      task.status = "queued";
      task.error = "计划任务：夜间 22:00 开始";
      bumpDownloads();
      return;
    }
    // 并发上限：排队等前面的任务收尾，`pumpQueue` 会在完成时补位。
    if (activeDownloads() >= Math.max(1, prefs().downloadConcurrency)) {
      task.status = "queued";
      bumpDownloads();
      return;
    }
    task.status = "downloading";
    task.error = undefined;
    bumpDownloads();
    // Http.downloadStart 是 Rust 异步任务，进度通过回调推回这里更新快照。
    void Http.downloadStart(task.id, task.url, task.file, task.name, downloadOptions(), (raw) => {
      applyProgress(task, raw);
      // 任务收尾后补位下一个排队任务。
      if (task.status === "done" || task.status === "failed") pumpQueue();
    });
  },

  async pause(id: string): Promise<void> {
    Http.downloadCancel(id);
  },

  async resume(id: string): Promise<void> {
    const task = tasks.get(id);
    if (!task) return;
    if (task.status === "paused" || task.status === "failed" || task.status === "queued") {
      // 断点续传交给 Rust：它读已有文件长度并带 `Range` 请求头。
      task.error = undefined;
      await downloadEngine.start(id);
    }
  },

  async remove(id: string, opts?: { deleteFile?: boolean }): Promise<void> {
    const task = tasks.get(id);
    Http.downloadCancel(id);
    tasks.delete(id);
    if (task && opts?.deleteFile) {
      try {
        Host.removeTree(task.file);
      } catch {
        // 删除失败不影响任务移除。
      }
    }
    bumpDownloads();
  },

  list(): DownloadTask[] {
    return [...tasks.values()].sort((a, b) => b.createdAt - a.createdAt).map((t) => ({ ...t }));
  },
};

/** 空出并发位后按创建时间补位排队任务（设计稿 s09b「到点自动开始 · 队列跨天延续」）。 */
export function pumpQueue(): void {
  const limit = Math.max(1, prefs().downloadConcurrency);
  if (activeDownloads() >= limit || !scheduleAllowsNow()) return;
  const queued = [...tasks.values()].filter((task) => task.status === "queued").sort((a, b) => a.createdAt - b.createdAt);
  for (const task of queued) {
    if (activeDownloads() >= limit) break;
    void downloadEngine.start(task.id);
  }
}
