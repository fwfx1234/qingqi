// 快速启动（设计稿 s10）：240 宽动作栏 + 动作表单（两列）+ 运行历史 + 深色输出区。
//
// 进程由宿主 `proc.spawn` 执行（Rust 侧拉起 /bin/sh 并流式回传），
// TSX 只负责表单、历史表格与输出滚动；退出码与耗时都来自真实进程。
//
// 状态机在 ./model（动作表 / 运行两个子模型），本文件只搭布局。
import { Text, View } from "nsh";
import { BtnText, Pill, StatusBar } from "../../src/ui/kit";
import { hintOf } from "../../src/ui/keys";
import type { PluginContext } from "../../src/sdk/types";
import { ActionForm } from "./panes/ActionForm";
import { ActionHeader } from "./panes/ActionHeader";
import { ActionRail } from "./panes/ActionRail";
import { OutputPane } from "./panes/OutputPane";
import { RunHistory } from "./panes/RunHistory";
import { useQuickLaunch } from "./model";

export function QuickLaunch(props: { ctx?: PluginContext }) {
  const model = useQuickLaunch(props.ctx);

  // 标题栏动作组要交给宿主渲染，JSX 只能在视图侧构造；applyExtra / applyNote 由模型去重。
  model.syncTitle(
    <View class="flex-row items-center gap-2">
      <BtnText label="＋ 新建动作" onPress={model.actions.addAction} testID="quick-add" />
      <BtnText label="删除" tone="danger" onPress={model.actions.removeAction} testID="quick-remove" />
    </View>
  );

  return (
    <View class="flex-1 flex-row bg-background" onKeyDown={model.onKey}>
      <ActionRail model={model} />
      <View class="flex-1 flex-col">
        <ActionHeader model={model} />
        <ActionForm model={model} />
        <RunHistory model={model} />
        <OutputPane model={model} />
        <StatusBar
          left={`${model.actions.current().kind.toUpperCase()} · ${model.actions.current().cwd || "—"}${
            model.runner.lastRun() ? ` · 最近 exit ${model.runner.lastRun()?.code ?? "signal"}` : ""
          }`}
          right={
            <View class="flex-row items-center gap-1.5">
              <If when={model.notice()}>
                <Pill text={model.notice()} tone="acc" />
              </If>
              <Text class="text-[11px] leading-[16px] text-ink-3">{`${hintOf("mod+shift+r")} 快速运行`}</Text>
            </View>
          }
        />
      </View>
    </View>
  );
}
