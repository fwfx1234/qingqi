// 输出区：stdout 行数 / stderr 行数 / 退出码、复制入口与深色滚动区。
//
// 输出内容都由 use-runner 持有；这里只负责展示与「空态该提示什么」。
import { Scroll, Text, View } from "nsh";
import { BtnText, SecLabel } from "../../../src/ui/kit";
import type { QuickModel } from "../model";
import { lineCount } from "../format";

export function OutputPane(props: { model: QuickModel }) {
  const { actions, runner } = props.model;

  return (
    <View class="flex-1 flex-col px-3.5 py-2">
      <View class="flex-row items-center gap-2">
        <SecLabel text="输出" />
        <Text class="text-[11px] leading-[16px] text-ink-3">
          {`stdout ${lineCount(runner.stdout())} 行 / stderr ${lineCount(runner.stderr())} 行${
            runner.exitCode() === null ? "" : ` · exit ${runner.exitCode()}`
          }`}
        </Text>
        <View class="flex-1" />
        <BtnText label="复制输出" onPress={() => void runner.copyOutput()} testID="quick-copy" />
      </View>
      <Scroll class="mt-1 flex-1 rounded-[6px] border border-border bg-[#1C1C1A] px-2.5 py-2">
        <Text class="font-mono text-[11px] leading-[17px] text-[#F2EFE9]">
          {runner.stdout() ||
            (actions.current().kind === "url" ? "打开 URL 不产生输出。" : "点「运行」执行；输出会实时出现在这里。")}
        </Text>
        <If when={runner.stderr()}>
          <Text class="mt-1 font-mono text-[11px] leading-[17px] text-[#E39A8B]">{runner.stderr()}</Text>
        </If>
      </Scroll>
    </View>
  );
}
