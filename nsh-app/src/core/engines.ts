// 官方 helper 的进程内实现（P0/P1 路径）：接口与跨进程 RPC 一致，
// 后续把实现换成独立进程时，插件代码零改动。
// 这里承载：download / remote / display / proxy 四个重引擎。
import { signal } from "nsh";
import { spawn } from "process";
import { run as runCommand } from "process";
import { Display, Host, Http } from "qingqi-native";
import { paths } from "./paths";
import { prefs } from "./prefs";
import type {
  DisplayMode,
  DisplayScreen,
  DownloadTask,
  HelperEvent,
  RemoteSession,
} from "../sdk/types";

type Listener = (event: HelperEvent) => void;

const listeners = new Set<Listener>();

function emit(event: HelperEvent) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // 插件回调异常不能打断引擎。
    }
  }
}

export function onEngineEvent(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/* ---------------------------------- 下载 ---------------------------------- */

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

/* ---------------------------------- 远程 ---------------------------------- */

const sessions = new Map<string, RemoteSession>();
const shells = new Map<string, ReturnType<typeof spawn>>();

function shellArgs(opts: { host: string; user: string; port?: number; keyPath?: string }): string[] {
  const args = ["-tt", "-o", "StrictHostKeyChecking=accept-new", "-p", String(opts.port ?? 22)];
  if (opts.keyPath) args.push("-i", opts.keyPath);
  args.push(`${opts.user}@${opts.host}`);
  return args;
}

export const remoteEngine = {
  async connect(opts: {
    id?: string;
    host: string;
    user: string;
    port?: number;
    keyPath?: string;
  }): Promise<RemoteSession> {
    const id = opts.id ?? `${opts.user}@${opts.host}:${opts.port ?? 22}`;
    const existing = sessions.get(id);
    if (existing && existing.status === "connected") return { ...existing };
    const session: RemoteSession = {
      id,
      host: opts.host,
      user: opts.user,
      port: opts.port ?? 22,
      status: "connecting",
    };
    sessions.set(id, session);
    try {
      const child = spawn("ssh", shellArgs(opts), { stdin: "pipe" });
      shells.set(id, child);
      // 输出只广播给订阅者，不再留一份无限增长的进程内缓冲。
      child.on("stdout", (text) => {
        emit({ type: "terminal.output", sessionId: id, payload: { text } });
      });
      child.on("stderr", (text) => {
        emit({ type: "terminal.output", sessionId: id, payload: { text } });
      });
      child.on("exit", (result) => {
        session.status = result.code === 0 ? "closed" : "failed";
        if (result.code !== 0) session.error = `ssh exited with ${result.code ?? result.signal}`;
        emit({ type: "terminal.exit", sessionId: id, payload: result });
      });
      session.status = "connected";
      emit({ type: "terminal.ready", sessionId: id, payload: { id } });
    } catch (error) {
      session.status = "failed";
      session.error = error instanceof Error ? error.message : String(error);
      emit({ type: "terminal.error", sessionId: id, payload: { message: session.error } });
    }
    return { ...session };
  },

  async write(sessionId: string, data: string): Promise<void> {
    const child = shells.get(sessionId);
    if (!child) throw new Error("session not connected");
    child.write(data);
  },

  async exec(sessionId: string, command: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
    const session = sessions.get(sessionId);
    if (!session) throw new Error("session not connected");
    const args = ["-o", "BatchMode=yes", "-p", String(session.port)];
    args.push(`${session.user}@${session.host}`, command);
    const output = await runCommand("ssh", args, { timeoutMs: 30_000 });
    return { code: output.code ?? null, stdout: output.stdout, stderr: output.stderr };
  },

  async disconnect(sessionId: string): Promise<void> {
    shells.get(sessionId)?.kill();
    shells.delete(sessionId);
    const session = sessions.get(sessionId);
    if (session) session.status = "closed";
  },

  list(): RemoteSession[] {
    return [...sessions.values()].map((s) => ({ ...s }));
  },
};

/* ---------------------------------- 显示 ---------------------------------- */

/** 原生层给的显示器与模式（字段名与 `qingqi-native` 的 d.ts 一致）。 */
type NativeScreen = {
  id: number;
  name: string;
  builtin: boolean;
  width: number;
  height: number;
  pointWidth: number;
  pointHeight: number;
  scale: number;
  hz: number;
};

type NativeMode = {
  index: number;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  hz: number;
  hidpi: boolean;
  current: boolean;
};

/** 面板点尺寸与像素尺寸之比，用来定 HiDPI 档位。 */
function scaleOf(mode: NativeMode): number {
  return mode.width > 0 ? mode.pixelWidth / mode.width : 1;
}

/** 把 CoreGraphics 的模式表压成「一行一个有效分辨率」：
 *  同一像素尺寸只留刷新率最高的那条，HiDPI 与 1x 分开成两条。 */
function foldModes(screenId: number, raw: NativeMode[]): DisplayMode[] {
  const seen = new Map<string, { mode: NativeMode; hz: number }>();
  for (const mode of raw) {
    const key = `${mode.pixelWidth}x${mode.pixelHeight}:${mode.hidpi ? "hidpi" : "1x"}`;
    const entry = seen.get(key);
    if (!entry) {
      seen.set(key, { mode, hz: mode.hz });
      continue;
    }
    // 当前模式优先，其次刷新率高的
    if (mode.current && !entry.mode.current) seen.set(key, { mode, hz: mode.hz });
    else if (mode.current === entry.mode.current && mode.hz > entry.hz) seen.set(key, { mode, hz: mode.hz });
  }
  const out: DisplayMode[] = [];
  for (const { mode } of seen.values()) {
    const hz = mode.hz > 1 ? `  ·  ${Math.round(mode.hz)} Hz` : "";
    out.push({
      id: `${screenId}:${mode.index}`,
      label: `${mode.pixelWidth} × ${mode.pixelHeight}${mode.hidpi ? "  ·  HiDPI" : hz}`,
      width: mode.pixelWidth,
      height: mode.pixelHeight,
      scale: scaleOf(mode),
      hidpi: mode.hidpi,
      current: mode.current,
      hz: mode.hz,
    });
  }
  // 大的在前，HiDPI 排在 1x 之前
  out.sort((a, b) => b.width * b.height - a.width * a.height || Number(b.hidpi) - Number(a.hidpi));
  return out;
}

let displaySnapshot: { id: string; at: number } | null = null;
let revertTimer: ReturnType<typeof setTimeout> | null = null;
/** 记住每台屏的当前模式 id，回滚时用。 */
const currentModeIds = new Map<string, string>();

function screens(): DisplayScreen[] {
  try {
    const raw = JSON.parse(Display.list()) as NativeScreen[];
    return Array.isArray(raw) ? raw.map((s) => ({ ...s, id: String(s.id) })) : [];
  } catch {
    return [];
  }
}

function modesOf(screenId: string): DisplayMode[] {
  const numeric = Number(screenId);
  if (!Number.isFinite(numeric)) return [];
  try {
    const raw = JSON.parse(Display.modes(numeric)) as NativeMode[];
    if (!Array.isArray(raw)) return [];
    const folded = foldModes(numeric, raw);
    const current = folded.find((m) => m.current);
    if (current) currentModeIds.set(screenId, current.id);
    return folded;
  } catch {
    return [];
  }
}

export const displayEngine = {
  screens,
  list(screenId?: string): DisplayMode[] {
    const target = screenId ?? currentModeIds.keys().next().value ?? screens()[0]?.id;
    return target ? modesOf(target) : [];
  },
  snapshot(): { id: string; at: number } {
    if (!displaySnapshot) {
      const first = screens()[0]?.id;
      const current = first ? currentModeIds.get(first) ?? "" : "";
      displaySnapshot = { id: current, at: Date.now() };
    }
    return displaySnapshot;
  },
  apply(modeId: string, revertInSecs = 15): { revertInSecs: number } {
    const [rawId, rawIndex] = modeId.split(":");
    const screenId = Number(rawId);
    const index = Number(rawIndex);
    if (!Number.isFinite(screenId) || !Number.isFinite(index)) {
      throw Object.assign(new Error(`无法识别的显示模式：${modeId}`), { code: "E_MODE" });
    }
    const before = currentModeIds.get(String(screenId)) ?? "";
    const result = Display.setMode(screenId, index);
    if (!result.ok) {
      throw Object.assign(new Error(result.error || "切换失败"), { code: "E_DISPLAY" });
    }
    displaySnapshot = { id: before, at: Date.now() };
    currentModeIds.set(String(screenId), modeId);
    if (revertTimer) clearTimeout(revertTimer);
    revertTimer = setTimeout(() => {
      revertTimer = null;
      const snapshot = displaySnapshot;
      displaySnapshot = null;
      if (snapshot?.id) {
        const [sid, idx] = snapshot.id.split(":");
        try {
          Display.setMode(Number(sid), Number(idx));
          currentModeIds.set(sid, snapshot.id);
        } catch {
          // 回滚失败只能如实报告
        }
      }
      emit({ type: "display.reverted", payload: { mode: snapshot?.id ?? "" } });
    }, revertInSecs * 1000);
    emit({ type: "display.changed", payload: { mode: modeId } });
    return { revertInSecs };
  },
  confirm(): void {
    if (revertTimer) clearTimeout(revertTimer);
    revertTimer = null;
    displaySnapshot = null;
  },
  restore(): void {
    const snapshot = displaySnapshot;
    if (revertTimer) clearTimeout(revertTimer);
    revertTimer = null;
    displaySnapshot = null;
    if (!snapshot?.id) return;
    const [sid, idx] = snapshot.id.split(":");
    try {
      Display.setMode(Number(sid), Number(idx));
      currentModeIds.set(sid, snapshot.id);
    } catch {
      // 同上
    }
  },
};

/* ---------------------------------- 代理 ---------------------------------- */

let proxyOn = false;

async function systemProxy(enable: boolean, port: number): Promise<void> {
  const host = "127.0.0.1";
  const service = "Wi-Fi";
  if (enable) {
    await runCommand("networksetup", ["-setwebproxy", service, host, String(port)]);
    await runCommand("networksetup", ["-setsecurewebproxy", service, host, String(port)]);
  } else {
    await runCommand("networksetup", ["-setwebproxystate", service, "off"]);
    await runCommand("networksetup", ["-setsecurewebproxystate", service, "off"]);
  }
}

export const proxyEngine = {
  async status(): Promise<{ enabled: boolean; host: string; port: number }> {
    return { enabled: proxyOn, host: "127.0.0.1", port: 8899 };
  },
  async enable(opts?: { port?: number }): Promise<void> {
    await systemProxy(true, opts?.port ?? 8899);
    proxyOn = true;
  },
  async disable(): Promise<void> {
    await systemProxy(false, 8899);
    proxyOn = false;
  },
};
