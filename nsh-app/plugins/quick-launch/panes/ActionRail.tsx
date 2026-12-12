// 左侧动作栏：搜索、动作列表与当前动作最近一次运行的摘要。
//
// 只读模型；选中动作切换由 use-actions 维护，运行摘要来自 use-runner。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { SecLabel } from "../../../src/ui/kit";
import { KindPill } from "./KindPill";
import type { QuickModel } from "../model";

export function ActionRail(props: { model: QuickModel }) {
  const { actions, runner } = props.model;

  return (
    <View class="w-[240px] shrink-0 flex-col border-r border-border px-2 pt-2.5">
      <Input
        value={actions.query()}
        onChange={(e: { value: string }) => actions.query.set(e.value)}
        placeholder="⌕ 搜索动作"
        class="h-[30px] w-full shrink-0 rounded-[6px] border border-input bg-card px-2 text-[11px] text-foreground"
        testID="quick-search"
      />
      <View class="mx-1.5 mb-1.5 mt-2 flex-row items-center">
        <SecLabel text="动作" />
        <View class="flex-1" />
        <Text class="text-[11px] leading-[16px] text-ink-3">{String(actions.actions().length)}</Text>
      </View>
      <Scroll class="flex-1">
        <Each of={actions.visibleActions()} key={(item) => item.id}>
          {(item) => (
            <View
              class="mb-[2px] rounded-[6px] px-2.5 py-2"
              classList={{ "bg-accent": actions.selected() === item().id }}
              onPress={() => actions.select(item().id)}
              testID={`quick-action-${item().id}`}
            >
              <View class="flex-row items-center gap-1.5">
                <KindPill kind={item().kind} />
                <Text class="flex-1 text-[12px] leading-[17px] text-foreground" style={{ numberOfLines: 1 }}>
                  {item().name}
                </Text>
                <If when={actions.selected() === item().id}>
                  <Text class="text-[11px] leading-[16px] text-primary">⌃</Text>
                </If>
              </View>
              <Text class="mt-1 font-mono text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
                {`${item().kind} · ${item().command}`}
              </Text>
            </View>
          )}
        </Each>
      </Scroll>
      <View class="mt-2.5 border-t border-border px-1.5 pb-2 pt-2">
        <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
          {runner.lastRun()
            ? `最近 exit ${runner.lastRun()?.code ?? "signal"} · ${((runner.lastRun()?.duration ?? 0) / 1000).toFixed(1)} s`
            : "还没有运行记录"}
        </Text>
      </View>
    </View>
  );
}
