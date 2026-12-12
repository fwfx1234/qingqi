// 图片压缩模型：组合「参数偏好」与「压缩队列」两个关注点。
//
//   use-settings  格式 / 质量 / 尺寸 / alpha / 自动保存 / 输出目录
//   use-queue     队列项 / 添加图片 / 逐张压缩 / 统计 / 清空 / 忙碌 / 通知
//
// 标题栏摘要（已节省总量）属于跨子模型的动作，留在这里处理；视图只依赖本文件。
import type { PluginContext } from "../../src/sdk/types";
import { applyNote } from "../../src/ui/title";
import { sizeLabel } from "./format";
import { useQueue } from "./use-queue";
import { useSettings } from "./use-settings";

/** 图片压缩模型：在 `ImageCompress` 渲染期调用一次。 */
export function useImageCompress(ctx?: PluginContext) {
  const qingqi = ctx?.qingqi;
  const settings = useSettings(qingqi);
  const queue = useQueue(qingqi, settings);

  // 标题栏摘要：已节省总量（设计稿 s11 标题右「已节省 2.1 MB」）。
  const saved = queue.savedBytes();
  applyNote(ctx, saved > 0 ? `已节省 ${sizeLabel(saved)}` : "");

  return { qingqi, settings, queue };
}

/** 模型类型：视图与各面板按需接收。 */
export type ImageCompressModel = ReturnType<typeof useImageCompress>;
