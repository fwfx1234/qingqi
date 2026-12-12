// 状态栏：内联画布用 36 高，独立窗口用 26 高；两者只差高度、背景与右侧提示。
import { Text, View } from "nsh";
import { MOD } from "../format";
import type { JsonModel } from "../use-json";

/** JSON 状态栏。 */
export function JsonStatusBar(props: { model: JsonModel }) {
  const model = props.model;
  return (
    <>
      <If when={model.inline}>
        <View class="h-9 shrink-0 flex-row items-center gap-4 border-t border-border/70 px-[22px]">
          <View class="flex-row items-center gap-1.5">
            <View
              class="h-[5px] w-[5px] rounded-full"
              classList={{
                "bg-primary": !model.error(),
                "bg-destructive": Boolean(model.error()),
              }}
            />
            <Text class="text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 1 }}>
              {model.status()}
            </Text>
          </View>
          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {model.notice() || `${MOD}↵ 运行查询`}
          </Text>
        </View>
      </If>
      <If when={!model.inline}>
        <View class="h-[26px] shrink-0 flex-row items-center gap-3 border-t border-border bg-secondary px-3.5">
          <View class="flex-row items-center gap-1.5">
            <View
              class="h-[5px] w-[5px] rounded-full"
              classList={{ "bg-primary": !model.error(), "bg-destructive": Boolean(model.error()) }}
            />
            <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
              {model.status()}
            </Text>
          </View>
          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {model.notice() || "UTF-8 · LF"}
          </Text>
        </View>
      </If>
    </>
  );
}
