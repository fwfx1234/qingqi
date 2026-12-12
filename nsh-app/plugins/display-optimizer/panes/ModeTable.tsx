// 右侧：模式表、HiDPI 过滤开关与操作按钮。
import { Scroll, Text, View } from "nsh";
import { TextButton, Toggle } from "../../../src/ui/Controls";
import { ConfirmButton } from "./ConfirmButton";
import { modeBadge } from "../format";
import type { DisplayModel } from "../use-display";

/** 模式表（设计稿 17 右主区）。 */
export function ModeTable(props: { model: DisplayModel }) {
  const model = props.model;
  return (
    <View class="flex-1 flex-col overflow-hidden px-6 pt-4">
      <View class="flex-row items-center">
        <Text class="flex-1 text-[12px] font-semibold text-foreground">显示模式</Text>
        <Text class="text-[10.5px] text-ink-3">
          {model.currentMode()?.label ? `当前 ${model.currentMode()!.label}` : "系统未报告当前模式"}
        </Text>
      </View>

      <Scroll class="mt-2 max-h-[208px] flex-1">
        <Each of={model.visibleModes()} key={(m) => m.id}>
          {(m) => (
            <View
              testID={`mode-${m().id}`}
              class="mb-1 flex-row items-center rounded-(--radius-control) px-3 py-2"
              classList={{
                "bg-accent": model.modeId() === m().id,
                "bg-transparent": model.modeId() !== m().id,
              }}
              onPress={() => model.modeId.set(m().id)}
            >
              <Text class="flex-1 text-[11px] text-foreground">{m().label}</Text>
              <Text
                class="text-[10px]"
                classList={{
                  "text-primary": model.modeId() === m().id || m().current,
                  "text-ink-3": model.modeId() !== m().id && !m().current,
                }}
              >
                {modeBadge(m(), model.screenId())}
              </Text>
            </View>
          )}
        </Each>
        <If when={model.modes().length === 0}>
          <Text class="mt-2 text-[10.5px] text-ink-3">
            {model.screens().length === 0
              ? "接上外接显示器后，这里会列出它的可用模式"
              : "没有读到模式表：这台显示器可能不允许程序切换分辨率"}
          </Text>
        </If>
      </Scroll>

      <View class="mt-1 flex-row items-center">
        <View class="flex-1">
          <Text class="text-[11px] text-foreground">HiDPI 高分辨率模式</Text>
          <Text class="mt-0.5 text-[10px] text-ink-3">
            {model.hidpiCount() > 0
              ? `本屏提供 ${model.hidpiCount()} 个 HiDPI 档，装上以后在系统设置里也能选到`
              : "安装后需重启 Mac 才能在系统设置里选到 HiDPI 模式"}
          </Text>
        </View>
        <Toggle
          checked={model.showHidpi()}
          onChange={(next) => model.showHidpi.set(next)}
          label="HiDPI 高分辨率模式"
        />
      </View>

      <View class="mt-3 flex-row items-center gap-4 pb-4">
        <ConfirmButton
          label={model.busy() ? "切换中…" : "应用所选模式"}
          disabled={model.busy() || !model.selectedMode() || model.selectedMode()?.current === true}
          onPress={model.apply}
        />
        <TextButton label="恢复系统默认" tone="muted" onPress={model.restoreDefault} />
        <TextButton label="重新检测" tone="muted" onPress={model.reload} />
      </View>
    </View>
  );
}
