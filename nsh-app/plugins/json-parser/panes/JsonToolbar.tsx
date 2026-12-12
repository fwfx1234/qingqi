// 工具栏：46 高，压缩 / 格式化 / 校验三个模式按钮 + 路径输入 + 查询 + 文本动作。
import { Text, View } from "nsh";
import { Btn, BtnText } from "../../../src/ui/kit";
import { JsonInput } from "./JsonInput";
import type { JsonModel } from "../use-json";

/** JSON 工具栏。 */
export function JsonToolbar(props: { model: JsonModel }) {
  const model = props.model;
  return (
    <View class="h-[46px] shrink-0 flex-row items-center gap-2 border-b border-border px-4">
      <Btn label="压缩" compact onPress={() => model.run("compact")} />
      <Btn label="格式化" compact onPress={() => model.run("format")} />
      <Btn label="校验" compact onPress={() => model.run("validate")} />
      <View class="ml-1.5 h-8 flex-1 flex-row items-center rounded-[6px] border border-input bg-card px-2.5">
        <Text class="mr-1 font-mono text-[12px] text-ink-3">$</Text>
        <JsonInput
          testID="json-query"
          value={model.query}
          onChange={(v) => model.query.set(v)}
          onSubmit={() => model.run("query")}
        />
      </View>
      <Btn label="查询" tone="primary" compact onPress={() => model.run("query")} />
      <BtnText label="清空" tone="muted" onPress={model.clear} />
      <BtnText label="复制结果" onPress={model.copy} />
    </View>
  );
}
