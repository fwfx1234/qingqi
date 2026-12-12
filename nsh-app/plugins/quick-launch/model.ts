// 快速启动模型：组合动作表与运行两个子模型，并处理标题栏与全局快捷键。
//
// model 只做门面与跨子模型动作，不实现持久化 / 进程细节；
// 视图与各面板只依赖这里导出的 `QuickModel`。
import { signal } from "nsh";
import type { JSX, KeyEvent } from "nsh";
import { chordOf } from "../../src/ui/keys";
import { applyExtra, applyNote } from "../../src/ui/title";
import type { PluginContext } from "../../src/sdk/types";
import { useActions } from "./use-actions";
import { useRunner } from "./use-runner";

/** 快速启动模型：在 `QuickLaunch` 渲染期调用一次。 */
export function useQuickLaunch(ctx?: PluginContext) {
  const qingqi = ctx?.qingqi;
  const notice = signal("");
  const actions = useActions(qingqi, notice);
  const runner = useRunner(qingqi, actions, notice);

  /**
   * 标题栏：右侧动作组由视图传入（model 是 .ts，不能写 JSX），
   * 状态摘要直接读运行模型。apply* 内部按 key / 内容去重。
   */
  const syncTitle = (extra: JSX.Element) => {
    applyExtra(ctx, `actions-${actions.actions().length}`, extra);
    const run = runner.lastRun();
    applyNote(
      ctx,
      runner.running() ? "运行中" : run ? `最近 exit ${run.code ?? "signal"} · ${(run.duration / 1000).toFixed(1)}s` : ""
    );
  };

  /** mod+shift+r 快速运行，与状态栏右侧的快捷键提示一致。 */
  const onKey = (event: KeyEvent) => {
    if (chordOf(event) === "mod+shift+r") void runner.execute();
  };

  return { notice, actions, runner, syncTitle, onKey };
}

/** 模型类型：视图与各面板按需接收。 */
export type QuickModel = ReturnType<typeof useQuickLaunch>;
