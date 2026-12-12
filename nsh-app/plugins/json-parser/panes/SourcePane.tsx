// 左栏：JSON 源输入、字符数、粘贴入口与本地处理说明。
import { Text, View } from "nsh";
import { BtnText, SecLabel } from "../../../src/ui/kit";
import { MOD } from "../format";
import { JsonInput } from "./JsonInput";
import type { JsonModel } from "../use-json";

/** JSON 源面板。 */
export function SourcePane(props: { model: JsonModel }) {
  const model = props.model;
  return (
    <View class="flex-[1.1] min-w-0 flex-col border-r border-border bg-card/80 px-4 py-3">
      <View class="flex-row items-center gap-2">
        <SecLabel text="JSON 源" />
        <View class="flex-1" />
        <BtnText label="粘贴" tone="muted" onPress={() => void model.paste()} />
        <If when={model.source().length > 0}>
          <Text class="text-[11px] leading-[16px] text-ink-3">{`${model.source().length} 字符`}</Text>
        </If>
      </View>
      <View class="mt-2 flex-1 min-h-0 rounded-[6px] bg-card">
        <JsonInput
          testID="json-source"
          value={model.source}
          onChange={(v) => model.source.set(v)}
          onSubmit={() => model.run(model.mode())}
          multiline
          placeholder='粘贴 JSON，例如 {"items": [{"sku": "SKU-77"}]}'
        />
      </View>
      <Text class="mt-2.5 text-[11px] leading-[16px] text-ink-3">
        {`${MOD}V 粘入 · 支持 50 MB 以内 · 结果与输入都留在本机`}
      </Text>
    </View>
  );
}
