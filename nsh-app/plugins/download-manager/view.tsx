// 下载管理器：真下载（`qingqi.engines.download`：fetch + 真实落盘 + 进度事件），
// 布局照设计稿 09：批量粘贴、四态筛选、逐行进度与操作、底部汇总。
//
// 状态机在 ./model（设置 / 任务两个子模型），视图按顶部输入、设置、筛选、列表拆开；
// 本文件只负责组合与底部状态栏，不再持有任何 signal / effect。
import { View } from "nsh";
import { StatusBar } from "../../src/ui/Controls";
import type { PluginContext } from "../../src/sdk/types";
import { BatchBar } from "./panes/BatchBar";
import { FilterBar } from "./panes/FilterBar";
import { humanSize } from "./format";
import { useDownloadManager } from "./model";
import { SettingsPanel } from "./panes/SettingsPanel";
import { TaskList } from "./panes/TaskList";

export function DownloadManager(props: { ctx: PluginContext }) {
  const model = useDownloadManager(props.ctx);
  const downloads = model.downloads;

  return (
    <View class="flex-1 flex-col bg-background">
      <BatchBar model={model} />
      <SettingsPanel model={model} />
      <FilterBar model={model} />
      <TaskList model={model} />
      <StatusBar
        left={`${downloads.rows().length} 个任务  ·  ${downloads.counts().进行中} 进行中  ·  总速度 ${downloads.totalSpeed() ? humanSize(downloads.totalSpeed()) : "0 B"}/s`}
        right={model.notice() || `保存到 ${model.settings.targetDir()}  ·  ${model.settings.speedLimit() ? `${model.settings.speedLimit()} MB 限速` : "不限速"}`}
      />
    </View>
  );
}
