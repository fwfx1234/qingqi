// 动作抬头：类型标牌、名称、置顶开关与运行 / 停止。
//
// 运行按钮只负责转发 use-runner 的 execute / stop，不在视图里判断进程状态。
import { View } from "nsh";
import { Input } from "nsh/base";
import { Btn, BtnText } from "../../../src/ui/kit";
import { KindPill } from "./KindPill";
import type { QuickModel } from "../model";

export function ActionHeader(props: { model: QuickModel }) {
  const { actions, runner } = props.model;

  return (
    <View class="shrink-0 flex-row items-center gap-2 border-b border-border px-3.5 py-2">
      <KindPill kind={actions.current().kind} />
      <Input
        value={actions.current().name}
        onChange={(e: { value: string }) => actions.patch({ name: e.value })}
        class="min-w-32 text-[15px] leading-[22px] text-foreground"
        testID="quick-name"
      />
      <BtnText
        label={actions.current().pinned ? "取消置顶" : "置顶"}
        tone="muted"
        onPress={() => actions.patch({ pinned: !actions.current().pinned })}
      />
      <View class="flex-1" />
      <View class="flex-row items-center gap-2">
        <Btn
          label={runner.running() ? "运行中…" : "运行"}
          glyph="▶"
          tone="primary"
          compact
          disabled={runner.running()}
          onPress={() => void runner.execute()}
          testID="quick-run"
        />
        <Btn label="停止" glyph="■" compact disabled={!runner.running()} onPress={runner.stop} testID="quick-stop" />
      </View>
    </View>
  );
}
