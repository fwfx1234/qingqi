// 左列：外接显示器列表与空态；底部提示当前是否在等待回滚确认。
import { Text, View } from "nsh";
import { screenSubtitle } from "../format";
import type { DisplayModel } from "../use-display";

/** 显示器列表（设计稿 17 左列）。 */
export function ScreenList(props: { model: DisplayModel }) {
  const model = props.model;
  return (
    <View class="w-[30%] flex-col border-r border-border px-4 pt-4">
      <Text class="mb-2 text-[11px] text-ink-3">外接显示器</Text>
      <View class="flex-1">
        <Each of={model.screens()} key={(s) => s.id}>
          {(s) => (
            <View
              testID={`screen-${s().id}`}
              class="mb-2 rounded-(--radius-card) border px-3 py-2.5"
              classList={{
                "border-primary bg-accent": model.screenId() === s().id,
                "border-border bg-transparent": model.screenId() !== s().id,
              }}
              onPress={() => model.selectScreen(s().id)}
            >
              <Text class="text-[11px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
                {s().name}
              </Text>
              <Text class="mt-0.5 text-[10px] text-ink-3" style={{ numberOfLines: 1 }}>
                {screenSubtitle(s())}
              </Text>
            </View>
          )}
        </Each>
        <If when={model.screens().length === 0}>
          <Text class="text-[10px] leading-4 text-ink-3">
            未检测到外接显示器。内置屏的分辨率请在系统设置的「显示器」里调整。
          </Text>
        </If>
      </View>
      <Text class="pb-4 text-[10px] text-ink-3">
        {model.revertIn() === null ? "切换后 15 秒内未确认将自动恢复原模式" : "正在等待确认，别关这个窗口"}
      </Text>
    </View>
  );
}
