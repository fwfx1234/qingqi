// JSON 解析（设计稿 s04）：默认 JSONPath 工作区，压缩 / 格式化 / 校验是按钮，无 Tab。
//
// 解析、查询、统计全部由 Rust `Json.process` 完成；状态与动作在 ./use-json，
// 视图只按「工具栏 / 源栏 / 结果栏 / 状态栏」组合。
import { View } from "nsh";
import type { PluginContext } from "../../src/sdk";
import { JsonStatusBar } from "./panes/JsonStatusBar";
import { JsonToolbar } from "./panes/JsonToolbar";
import { ResultPane } from "./panes/ResultPane";
import { SourcePane } from "./panes/SourcePane";
import { useJson } from "./use-json";

export function JsonParser(props: { ctx?: PluginContext }) {
  const model = useJson(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <JsonToolbar model={model} />

      {/* 工作区：左 1.1 源 / 右 1 结果 */}
      <View class="flex-1 flex-row min-h-0">
        <SourcePane model={model} />
        <ResultPane model={model} />
      </View>

      <JsonStatusBar model={model} />
    </View>
  );
}
