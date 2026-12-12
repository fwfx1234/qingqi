// 图片压缩（设计稿 s11）：顶部参数条 + 来源条 + 五列表格 + 26 高状态栏。
//
// 核心在 Rust：`image::compress_file` 读源文件、缩放重编码、写目标文件，
// 只把尺寸与字节数回传；TSX 只维护队列、参数与状态文案。
//
// 状态机在 ./model（参数偏好 / 压缩队列），视图按参数条、来源条、表格、状态栏拆开；
// 本文件只负责组合。
import { View } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { CompressStatusBar } from "./panes/CompressStatusBar";
import { ParameterBar } from "./panes/ParameterBar";
import { QueueTable } from "./panes/QueueTable";
import { SourceBar } from "./panes/SourceBar";
import { useImageCompress } from "./model";

export function ImageCompress(props: { ctx?: PluginContext }) {
  const model = useImageCompress(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <ParameterBar model={model} />
      <SourceBar model={model} />
      <QueueTable model={model} />
      <CompressStatusBar model={model} />
    </View>
  );
}
