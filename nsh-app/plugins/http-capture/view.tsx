// HTTP 抓包：真实本地代理（Rust 线程监听 127.0.0.1），记录明文 HTTP 请求与响应。
// HTTPS 通过 CONNECT 隧道记录目标主机，但当前不解密内容；界面会明确标出这一点。
//
// 状态机在 ./model，视图按「工具条 / 筛选行 / 请求表 / 详情 / 规则弹层」分开。
import { Text, View } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { StatusBar } from "../../src/ui/Controls";
import { TopBar } from "./panes/TopBar";
import { FilterBar } from "./panes/FilterBar";
import { RequestTable } from "./panes/RequestTable";
import { DetailPane } from "./panes/DetailPane";
import { RulesDialog } from "./panes/RulesDialog";
import { useCapture } from "./model";

export function HttpCapture(props: { ctx: PluginContext }) {
  const model = useCapture(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-col bg-background">
        <TopBar model={model} />
        <FilterBar model={model} />

        <View class="flex-1 flex-row">
          <RequestTable model={model} />
          <DetailPane model={model} />
        </View>

        <StatusBar
          left={`${model.recording() ? "代理运行中" : "代理已停止"} · 127.0.0.1:${model.port()}`}
          center={<Text class="text-[10px] text-primary">{model.notice()}</Text>}
          right={`系统代理 ${model.systemProxy() ? "开启" : "关闭"} · HTTPS ${model.httpsDecrypt() ? "已解密" : "仅隧道"}`}
        />
      </View>

      <RulesDialog model={model} />
    </View>
  );
}
