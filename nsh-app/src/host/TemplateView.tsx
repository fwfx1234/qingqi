// 模板插件渲染器：宿主按 none / list / doc 三种模式渲染，插件只给数据。
//
// 数据状态在 ./template/use-template，列表形态在 ./template/TemplateListView；
// 本文件按 handler.mode 选择形态。
import { Scroll, Text, View } from "nsh";
import type { TemplateAction, TemplateHandler } from "../sdk/types";
import { TemplateListView } from "./template/TemplateListView";
import { useTemplate } from "./template/use-template";

export function TemplateView(props: {
  handler: TemplateHandler;
  action: TemplateAction;
  input: string;
  /** 宿主注入的实时输入订阅（内联 / 原生包容器各自提供）。 */
  subscribeInput?: (cb: (text: string) => void) => () => void;
}) {
  const model = useTemplate(props);

  if (props.handler.mode === "none") {
    return (
      <View class="flex-1 items-center justify-center gap-2">
        <Text class="text-[13px] text-foreground">已执行</Text>
        <Text class="text-[11px] text-ink-3">{model.status() || props.action.code}</Text>
      </View>
    );
  }

  if (props.handler.mode === "doc") {
    return (
      <Scroll class="flex-1 px-5 py-4">
        <Text class="text-[13px] leading-6 text-foreground">{model.doc() || "没有内容"}</Text>
      </Scroll>
    );
  }

  return <TemplateListView model={model} />;
}
