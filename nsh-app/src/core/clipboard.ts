// 剪贴板核心：监听系统剪贴板、入库、图片落盘、置顶与清理。
// 历史的 SQL 拼装、去重与上限裁剪在 Rust（qingqi-native 的 Db.clipboard）完成，
// 这里只保留宿主胶水：系统剪贴板读取、图片落盘、采集偏好、变更信号与监听。
import * as fsp from "fs/promises";
import { Clipboard, signal } from "nsh";
import { Db } from "qingqi-native";
import type { HostOutcome } from "qingqi-native";
import type { ClipKind, ClipRecord } from "../sdk/types";
import { fileFor } from "./db";
import { ensureDirs, paths } from "./paths";
import { prefs } from "./prefs";

const OWNER = "com.qingqi.clipboard";
const TABLE = "q_com_qingqi_clipboard_clips";
const DB_FILE = fileFor(OWNER);
export const MAX_RECORDS = 500;

export const clipVersion = signal(0);
export const clipReady = signal(false);

const lastSeen = { text: "", imageUrl: "", files: "" };
let watcher: ReturnType<typeof setInterval> | null = null;
let started = false;

const listeners = new Set<() => void>();

function bump() {
  clipVersion.update((n) => n + 1);
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // 订阅者异常不应影响剪贴板采集。
    }
  }
}

/** 订阅历史变化（新增 / 置顶 / 删除 / 清空）。返回取消订阅函数。 */
export function onChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * 调用 Rust 剪贴板历史操作并解析结果。
 * @param op 操作名。
 * @param payload JSON 参数对象。
 * @returns Rust 返回的 JSON 值。
 */
function call<T>(op: string, payload: Record<string, unknown> = {}): T {
  const outcome: HostOutcome = Db.clipboard(DB_FILE, TABLE, op, JSON.stringify(payload), MAX_RECORDS);
  if (!outcome.ok) throw new Error(`剪贴板操作 ${op} 失败：${outcome.error}`);
  return JSON.parse(outcome.data || "null") as T;
}

/** 确保表结构存在（幂等）。 */
function ensureSchema(): void {
  call("ensure");
}

/** 查询历史（按时间倒序，置顶在前）。 */
export function historyQuery(opts?: {
  kind?: ClipKind | "all" | "pinned";
  text?: string;
  limit?: number;
  offset?: number;
}): ClipRecord[] {
  ensureSchema();
  return call<ClipRecord[]>("query", {
    kind: opts?.kind ?? "all",
    text: opts?.text ?? "",
    limit: opts?.limit ?? MAX_RECORDS,
    offset: opts?.offset ?? 0,
  });
}

/** 统计历史条数。 */
export function historyCount(kind: ClipKind | "all" | "pinned" = "all"): number {
  ensureSchema();
  return call<number>("count", { kind });
}

/** 按 id 读取一条记录；不存在返回 `null`。 */
export function historyGet(id: number): ClipRecord | null {
  ensureSchema();
  return call<ClipRecord | null>("get", { id });
}

/** 手动添加一条记录（含去重与上限裁剪），返回新 id。 */
export function historyAdd(record: {
  kind: ClipKind;
  content: string;
  pinned?: boolean;
  at?: number;
  source?: string;
  imagePath?: string;
  files?: string[];
}): number {
  ensureSchema();
  const id = call<number>("add", record);
  bump();
  return id;
}

/** 设置/取消置顶。 */
export function historyPin(id: number, pinned: boolean): void {
  ensureSchema();
  call("pin", { id, pinned });
  bump();
}

/** 删除一条记录。 */
export function historyRemove(id: number): void {
  ensureSchema();
  call("remove", { id });
  bump();
}

/** 清空历史；返回实际删除条数。 */
export function historyClear(keepPinned = true): number {
  ensureSchema();
  const removed = call<number>("clear", { keepPinned });
  bump();
  return removed;
}

async function persistImage(url: string): Promise<string | undefined> {
  try {
    await ensureDirs();
    const response = await fetch(url);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const name = `${Date.now()}.png`;
    const path = `${paths.clipboard}/${name}`;
    await fsp.writeFile(path, bytes);
    return path;
  } catch {
    return undefined;
  }
}

/** 捕获当前剪贴板；返回新增（或去重后）的记录。 */
export async function capture(): Promise<ClipRecord | null> {
  try {
    if (await Clipboard.hasImage()) {
      const image = await Clipboard.readImage();
      if (image) {
        lastSeen.imageUrl = image.url;
        const path = await persistImage(image.url);
        const id = historyAdd({
          kind: "image",
          content: `图片 ${image.size.width} × ${image.size.height}`,
          source: "系统剪贴板",
          imagePath: path,
        });
        return historyGet(id);
      }
    }
    const files = await Clipboard.readFiles();
    if (files.length) {
      const list = files.map((url) => {
        try {
          return decodeURIComponent(url.replace(/^file:\/\//, ""));
        } catch {
          return url;
        }
      });
      lastSeen.files = list.join("\n");
      const id = historyAdd({ kind: "files", content: list.join("\n"), source: "访达", files: list });
      return historyGet(id);
    }
    if (await Clipboard.hasText()) {
      const text = await Clipboard.readText();
      if (text && text !== lastSeen.text) {
        lastSeen.text = text;
        const id = historyAdd({ kind: classify(text).kind, content: text });
        return historyGet(id);
      }
    }
  } catch {
    // 权限被拒或剪贴板暂时不可读：下次再试。
  }
  return null;
}

/** 应用运行期间持续监听，最多 700ms 一次。 */
export function startClipboardWatcher(): void {
  if (started) return;
  started = true;
  ensureSchema();
  clipReady.set(true);
  const tick = async () => {
    // 后台轮询只读文本：图片 / 文件按需在「捕获当前」里读，
    // 避免无桌面环境（测试宿主）不支持图片剪贴板时反复报错。
    try {
      if (await Clipboard.hasText()) {
        const text = await Clipboard.readText();
        if (text && text !== lastSeen.text) {
          lastSeen.text = text;
          const current = prefs();
          const { kind } = classify(text);
          // 采集类型：设计稿 08b 的开关只采勾选的类型。
          const allowed =
            (kind === "text" && current.clipboardCaptureText) ||
            (kind === "image" && current.clipboardCaptureImage) ||
            ((kind === "link" || kind === "files") && current.clipboardCaptureText);
          // 过滤规则：命中任意一条就跳过，不入库。
          const lower = text.toLowerCase();
          const filtered = (current.clipboardFilterRules ?? []).some(
            (rule) => rule.trim() && lower.includes(rule.trim().toLowerCase())
          );
          if (allowed && !filtered) {
            const capped = text.length > current.clipboardMaxLen
              ? `${text.slice(0, current.clipboardMaxLen)}…`
              : text;
            historyAdd({ kind, content: capped });
            bump();
          }
        }
      }
    } catch {
      // 权限被拒或剪贴板暂时不可读：下次再试。
    }
  };
  watcher = setInterval(tick, 700);
  tick();
}

export function stopClipboardWatcher(): void {
  if (watcher !== null) {
    clearInterval(watcher);
    watcher = null;
  }
  started = false;
}

export function markSeen(text: string): void {
  lastSeen.text = text;
}

/**
 * 文本分类：URL → link，其余一律 text。
 * 不再单独识别「代码」：多行片段、JSON 与普通文本混在一起，
 * 单独分一类既猜不准，也让筛选栏多一个几乎没人用的入口。
 * @param text 剪贴板文本。
 * @returns 分类结果。
 */
export function classify(text: string): { kind: ClipKind } {
  const value = text.trim();
  if (/^https?:\/\//i.test(value)) return { kind: "link" };
  return { kind: "text" };
}

export { classify as classifyText };
