// 图片压缩的队列：添加图片、逐张压缩、汇总统计与清空。
//
// 压缩本身走 Rust 的按文件接口（`media.image.compressFile`）；这里只维护队列状态，
// 并逐行回填成功 / 失败结果，单张失败不影响其它图片。
import type { Qingqi } from "../../src/sdk/types";
import { IMAGE_FILTER, pickInbox } from "../../src/ui/pick";
import { persistent } from "../../src/ui/state";
import { stemOf } from "./format";
import { ID, type Item } from "./types";
import type { SettingsModel } from "./use-settings";

/** 队列模型：在 `useImageCompress` 里调用一次。 */
export function useQueue(qingqi: Qingqi | undefined, settings: SettingsModel) {
  const items = persistent<Item[]>(ID, "items", []);
  // 压缩执行状态属于队列，不属于参数偏好；放这里避免 settings 承担运行期状态。
  const busy = persistent<boolean>(ID, "busy", false);
  const notice = persistent<string>(ID, "notice", "");

  /** 添加图片：选择器回传字节落到收件目录，尺寸与字节数由 Rust probe 读取。 */
  const addFiles = async () => {
    if (!qingqi) return;
    const host = qingqi;
    try {
      const picked = await pickInbox(host, { filters: [IMAGE_FILTER] });
      if (!picked.length) {
        notice.set("未选择图片");
        return;
      }
      const added: Item[] = [];
      for (const file of picked) {
        let probe = { width: 0, height: 0, bytes: 0, format: "" };
        try {
          probe = await host.media.image.probe(file.path);
        } catch {
          // 探测失败仍加入队列，压缩时会给出原因。
        }
        added.push({
          path: file.path,
          name: file.name || file.path.split("/").pop() || file.path,
          width: probe.width,
          height: probe.height,
          original: probe.bytes || file.bytes,
          compressed: 0,
          outWidth: 0,
          outHeight: 0,
          state: "pending",
          error: "",
          output: "",
        });
      }
      items.update((list) => [...added, ...list.filter((item) => !added.some((next) => next.path === item.path))]);
      notice.set(`已添加 ${added.length} 张图片`);
    } catch (error) {
      notice.set(`选择图片失败：${String(error)}`);
    }
  };

  /** 压缩队列：逐张调用 Rust 的按文件压缩，失败只影响该行。 */
  const compressAll = async () => {
    if (!qingqi) return;
    const host = qingqi;
    const pending = items().filter((item) => item.state !== "done");
    if (!pending.length) {
      notice.set("没有待压缩的图片");
      return;
    }
    busy.set(true);
    const base = settings.autoSave() ? settings.dir() : `${(await host.app.paths()).temp}/qingqi-compress`;
    let done = 0;
    for (const item of pending) {
      const extension = settings.format() === "jpeg" ? "jpg" : settings.format();
      const target = `${base}/${stemOf(item.name)}.${extension}`;
      try {
        const result = await host.media.image.compressFile(item.path, target, {
          format: settings.format(),
          quality: settings.quality(),
          keepAlpha: settings.alpha(),
          maxDimension: settings.dimension(),
        });
        items.update((list) =>
          list.map((row) =>
            row.path === item.path
              ? {
                  ...row,
                  compressed: result.bytes,
                  outWidth: result.width,
                  outHeight: result.height,
                  state: "done",
                  output: result.path,
                  error: "",
                }
              : row
          )
        );
        done += 1;
      } catch (error) {
        items.update((list) =>
          list.map((row) =>
            row.path === item.path ? { ...row, state: "failed", error: String((error as { message?: string })?.message ?? error) } : row
          )
        );
      }
    }
    busy.set(false);
    notice.set(`已按 ${settings.format().toUpperCase()} 质量 ${settings.quality()} 压缩 ${done} 张`);
  };

  const totals = () => {
    const original = items().reduce((sum, item) => sum + item.original, 0);
    const compressed = items().reduce((sum, item) => sum + (item.state === "done" ? item.compressed : 0), 0);
    const doneCount = items().filter((item) => item.state === "done").length;
    const saved = original > 0 && compressed > 0 ? Math.round((1 - compressed / original) * 100) : 0;
    return { original, compressed, saved, doneCount };
  };

  const savedBytes = () => {
    const { original, compressed } = totals();
    return original > compressed && compressed > 0 ? original - compressed : 0;
  };

  /** 清空列表：只清队列与提示，参数偏好保留。 */
  const clear = () => {
    items.set([]);
    notice.set("已清空列表");
  };

  return { items, busy, notice, addFiles, compressAll, totals, savedBytes, clear };
}

/** 队列模型类型。 */
export type QueueModel = ReturnType<typeof useQueue>;
