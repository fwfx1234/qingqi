// 内联画布里的插件视图（宿主层）：模板插件走 DSL，其余走 def.render。
// 渲染异常不连累启动器：收起画布、回到列表并展示错误条（设计稿 19）。
import { View } from "nsh";
import { definitionOf } from "../core/registry";
import { closeInline, invoke } from "../core/runtime/lifecycle";
import { contextFor, onInlineInput } from "../core/runtime/session";
import { reportExecutionFailure } from "../core/failures";
import { isPluginEnabled } from "../core/prefs";
import { TemplateView } from "./TemplateView";
import type { InlineSession } from "../core/runtime/state";

export function InlinePluginView(props: { session: InlineSession }) {
  const def = definitionOf(props.session.pluginId);
  if (!def || !isPluginEnabled(def.id)) return null;
  if (def.manifest.type === "template" && !def.render) {
    const handler = def.template?.[props.session.featureId] ?? Object.values(def.template ?? {})[0];
    if (!handler) return null;
    return (
      <TemplateView
        handler={handler}
        action={{ code: props.session.featureId, type: "text", payload: props.session.input }}
        input={props.session.input}
        subscribeInput={(cb) =>
          onInlineInput((pluginId, text) => {
            if (pluginId === props.session.pluginId) cb(text);
          })
        }
      />
    );
  }
  if (!def.render) return null;
  const ctx = contextFor(def.id, "inline");
  try {
    const rendered = def.render(ctx);
    if (rendered instanceof Promise) {
      return <View class="flex-1" />;
    }
    return rendered as never;
  } catch (error) {
    // 渲染过程中不写信号：延到下一轮再收画布 + 报错。
    const featureId = props.session.featureId || "open";
    const input = props.session.input;
    setTimeout(() => {
      closeInline();
      reportExecutionFailure(def.manifest.name, error, () => invoke(def.id, featureId, input));
    }, 0);
    return <View class="flex-1" />;
  }
}
