// 下载管理器模型门面：组合「设置」与「任务」两个关注点，视图只依赖本文件。
//
//   use-settings   设置面板开关 + 宿主设置读取 / 写回
//   use-downloads  任务列表、进度订阅、批量添加与逐行操作
//
// 状态提示由两者共用：设置保存失败和任务操作反馈都落在同一条底部状态栏。
import { signal } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { useDownloads } from "./use-downloads";
import { useSettings } from "./use-settings";

/** 下载管理器模型：在 `DownloadManager` 渲染期调用一次。 */
export function useDownloadManager(ctx: PluginContext) {
  const qingqi = ctx.qingqi;
  const notice = signal("");

  const settings = useSettings(qingqi, notice);
  const downloads = useDownloads(qingqi, notice, settings);

  return { notice, settings, downloads };
}

/** 模型类型：视图与各展示组件按需接收。 */
export type DownloadModel = ReturnType<typeof useDownloadManager>;
