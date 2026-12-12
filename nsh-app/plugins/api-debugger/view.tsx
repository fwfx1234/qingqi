// API 调试器：真实发送 HTTP 请求，集合、参数、请求头、请求体、鉴权与环境变量都可编辑并持久化。
// 响应直接来自网络：状态码、耗时、大小、响应头与响应体都是真的。
//
// 状态机在 ./model（工作区 / 发送 / cURL 导入三个子模型），视图按集合、请求行、
// 请求编辑、响应、导入弹层拆开；本文件只负责组合。
import { Text, View } from "nsh";
import { StatusBar } from "../../src/ui/Controls";
import type { PluginContext } from "../../src/sdk/types";
import { CollectionPane } from "./panes/CollectionPane";
import { CurlImportDialog } from "./panes/CurlImportDialog";
import { RequestBar } from "./panes/RequestBar";
import { RequestTabs } from "./panes/RequestTabs";
import { ResponsePane } from "./panes/ResponsePane";
import { useApiDebugger } from "./model";

export function ApiDebugger(props: { ctx: PluginContext }) {
  const model = useApiDebugger(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row bg-background">
        <CollectionPane model={model} />

        <View class="flex-1 flex-col">
          <RequestBar model={model} />
          <RequestTabs model={model} />
          <ResponsePane model={model} />

          <StatusBar
            left={`环境 ${model.workspace.envName()} · ${model.workspace.vars().filter((v) => v.enabled).length} 个变量 · 自动保存`}
            right={<Text class="text-[10px] text-primary">{model.notice()}</Text>}
          />
        </View>
      </View>

      <CurlImportDialog model={model} />
    </View>
  );
}
