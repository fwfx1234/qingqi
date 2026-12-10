// 独立窗口里的插件宿主：统一外壳 + 插件内容 + 分离/归并动作。
import { Text, View, effect } from "nsh";
import type { JSX } from "nsh";
import { currentWindow } from "nsh/desktop";
import { Chrome } from "../ui/Chrome";
import { ErrorView } from "../ui/States";
import type { IconName } from "../ui/Icon";
import { definitionOf } from "../core/registry";
import { contextFor, headerExtras, headerNotes, invoke } from "../core/runtime";
import { reasonOf, reportExecutionFailure } from "../core/failures";
import { TemplateView } from "./TemplateView";

/**
 * 窗口内渲染插件：模板插件走 DSL，其余走 `def.render`。
 * 插件渲染抛错时窗口不崩，就地给通用错误态（设计稿 26）并把详情写进日志。
 * @param def 插件定义。
 * @param featureId 触发这次打开的功能 id。
 * @param ctx 插件上下文。
 * @returns 窗口内容。
 */
function renderWindowBody(
  def: NonNullable<ReturnType<typeof definitionOf>>,
  featureId: string,
  ctx: ReturnType<typeof contextFor>
): JSX.Element {
  if (def.manifest.type === "template") {
    const handler = def.template?.[featureId] ?? Object.values(def.template ?? {})[0];
    return handler ? (
      <TemplateView handler={handler} action={{ code: featureId, type: "text", payload: "" }} input="" />
    ) : (
      <View class="flex-1" />
    );
  }
  if (!def.render) return <View class="flex-1" />;
  try {
    return (def.render(ctx) ?? <View class="flex-1" />) as JSX.Element;
  } catch (error) {
    setTimeout(() => reportExecutionFailure(def.manifest.name, error, () => invoke(def.id, featureId)), 0);
    return (
      <View class="flex-1 bg-background">
        <ErrorView reason={`插件渲染失败：${reasonOf(error)}`} onRetry={() => invoke(def.id, featureId)} />
      </View>
    );
  }
}

export function PluginWindow(props: { pluginId: string; featureId: string; windowId: string }) {
  const def = definitionOf(props.pluginId);
  const win = currentWindow();

  effect(() => {
    // 窗口关闭时把激活状态交还给运行时（由它按留存策略回收）。
    return win.on("close", () => {});
  });

  if (!def) {
    return (
      <View class="flex-1 bg-background p-6">
        <ErrorView reason={`插件 ${props.pluginId} 未注册`} />
      </View>
    );
  }

  const ctx = contextFor(def.id, "window", props.windowId);
  const body = renderWindowBody(def, props.featureId, ctx);

  return (
    <Chrome
      title={def.manifest.name}
      icon={(def.manifest.icon as IconName) ?? undefined}
      right={
        <View class="flex-row items-center gap-3">
          <HeaderExtra pluginId={def.id} />
          <HeaderNote pluginId={def.id} />
        </View>
      }
    >
      {body as never}
    </Chrome>
  );
}

/** 标题栏右侧的插件动作（`＋ 新建` / `删除`）；插件通过 `ctx.setTitleExtra` 交出来。 */
function HeaderExtra(props: { pluginId: string }) {
  const node = headerExtras()[props.pluginId];
  if (!node) return null;
  return <View class="flex-row items-center gap-1">{node}</View>;
}

/** 标题栏右侧的插件状态；自己读信号，避免整窗重算。 */
function HeaderNote(props: { pluginId: string }) {
  const note = headerNotes()[props.pluginId] ?? "";
  if (!note) return null;
  return <Text class="text-[11px] text-ink-3">{note}</Text>;
}
