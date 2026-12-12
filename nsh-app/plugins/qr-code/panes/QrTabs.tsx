// 生成 / 识别 / 历史三个页签：只切换模型里的 tab，不承担任何业务。
import { Text, View } from "nsh";
import type { QrModel } from "../model";
import type { Tab } from "../types";

/** 页签顺序与文案固定，testID 由 id 拼出（tests 依赖）。 */
const TABS: [Tab, string][] = [
  ["generate", "生成"],
  ["scan", "识别"],
  ["history", "历史"],
];

/** 页签栏。 */
export function QrTabs(props: { model: QrModel }) {
  const { tab } = props.model;

  return (
    <View class="shrink-0 flex-row items-center gap-3 border-b border-border px-4">
      <Each of={TABS} key={(pair) => pair[0]}>
        {(pair) => (
          <View
            class="h-9 shrink-0 flex-row items-center border-b-[2px]"
            classList={{
              "border-primary": tab() === pair()[0],
              "border-transparent": tab() !== pair()[0],
            }}
            onPress={() => tab.set(pair()[0])}
            testID={`qr-tab-${pair()[0]}`}
          >
            <Text
              class="text-[12px] leading-[19px]"
              classList={{
                "font-semibold text-foreground": tab() === pair()[0],
                "text-ink-2": tab() !== pair()[0],
              }}
            >
              {pair()[1]}
            </Text>
          </View>
        )}
      </Each>
      <View class="flex-1" />
      <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">自动判断失败时手动兜底</Text>
    </View>
  );
}
