// 下载任务：列表读取、进度订阅、筛选计数、批量添加与逐行操作，
// 同时承载顶部输入框内容与底部状态提示。
//
// 进度订阅只在模型里注册一次，并由 effect 的清理函数退订；
// 任务行只拿到 Each 的访问器，不把数组快照传进自定义组件。
import { effect, signal } from "nsh";
import type { Signal } from "nsh";
import type { DownloadTask, Qingqi } from "../../src/sdk/types";
import type { Filter } from "./format";
import { matches } from "./format";
import type { SettingsModel } from "./use-settings";

/**
 * 任务模型：在 `useDownloadManager` 里调用一次。
 * `notice` / `settings` 由模型注入：设置保存失败与任务操作反馈共用同一条提示。
 */
export function useDownloads(qingqi: Qingqi, notice: Signal<string>, settings: SettingsModel) {
  const rows = signal<DownloadTask[]>([]);
  const filter = signal<Filter>("全部");
  const input = signal("");

  /** 重新拉全量任务；失败时退回空列表，避免界面停在旧数据。 */
  const refresh = () => {
    qingqi.engines.download.list().then((list) => rows.set(list), () => rows.set([]));
  };

  // 首次挂载拉一次列表，并订阅进度事件；清理时退订，防止重复注册回调。
  effect(() => {
    refresh();
    const off = qingqi.engines.download.onProgress(() => refresh());
    return () => off();
  });

  /** 各筛选项的实时计数（含「全部」）。 */
  const counts = (): Record<Filter, number> => ({
    全部: rows().length,
    进行中: rows().filter((t) => matches(t, "进行中")).length,
    已完成: rows().filter((t) => matches(t, "已完成")).length,
    失败: rows().filter((t) => matches(t, "失败")).length,
  });

  /** 当前筛选后要展示的任务。 */
  const visible = (): DownloadTask[] => rows().filter((t) => matches(t, filter()));

  /** 所有下载中任务的速度之和（字节/秒）。 */
  const totalSpeed = () => rows().reduce((sum, t) => sum + (t.status === "downloading" ? t.speed : 0), 0);

  const addBatch = async () => {
    const urls = input()
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\//.test(line));
    if (!urls.length) {
      notice.set("没有可下载的链接（需要 http/https）");
      return;
    }
    notice.set(`正在添加 ${urls.length} 个任务…`);
    let added = 0;
    for (const url of urls) {
      try {
        const task = await qingqi.engines.download.add({ url, dir: settings.targetDir(), priority: settings.priority() });
        await qingqi.engines.download.start(task.id);
        added += 1;
      } catch (err) {
        notice.set(`添加失败：${(err as Error)?.message ?? err}`);
      }
    }
    input.set("");
    refresh();
    if (added) notice.set(`已加入 ${added} 个下载任务`);
  };

  const paste = async () => {
    const text = await qingqi.clipboard.readText().catch(() => "");
    if (!text) {
      notice.set("剪贴板里没有链接");
      return;
    }
    input.set(text);
    notice.set("已粘贴剪贴板内容");
  };

  const pauseAll = async () => {
    const active = rows().filter((t) => t.status === "downloading");
    for (const task of active) await qingqi.engines.download.pause(task.id).catch(() => undefined);
    refresh();
    notice.set(`已暂停 ${active.length} 个任务`);
  };

  const clearDone = async () => {
    const done = rows().filter((t) => t.status === "done");
    for (const task of done) await qingqi.engines.download.remove(task.id).catch(() => undefined);
    refresh();
    notice.set(`已清空 ${done.length} 个已完成任务`);
  };

  /** 行内主按钮：暂停 / 继续 / 开始排队任务；完成后刷新列表。 */
  const toggleRow = async (task: DownloadTask) => {
    if (task.status === "downloading") await qingqi.engines.download.pause(task.id).catch(() => undefined);
    else if (task.status === "paused" || task.status === "failed") {
      await qingqi.engines.download.resume(task.id).catch(() => undefined);
    } else if (task.status === "queued") {
      await qingqi.engines.download.start(task.id).catch(() => undefined);
    }
    refresh();
  };

  const removeRow = async (task: DownloadTask) => {
    await qingqi.engines.download.remove(task.id, { deleteFile: false }).catch(() => undefined);
    refresh();
    notice.set(`已移除 ${task.name}`);
  };

  /** 在 Finder 里打开保存目录（设置里的目录去掉 `~` 前缀）。 */
  const openDir = async () => {
    const path = settings.targetDir().replace("~", "");
    try {
      await qingqi.app.revealInFolder(path);
    } catch (err) {
      notice.set(`打不开目录：${(err as Error)?.message ?? err}`);
    }
  };

  return {
    rows,
    filter,
    input,
    notice,
    counts,
    visible,
    totalSpeed,
    addBatch,
    paste,
    pauseAll,
    clearDone,
    toggleRow,
    removeRow,
    openDir,
  };
}

/** 任务模型类型。 */
export type DownloadsModel = ReturnType<typeof useDownloads>;
