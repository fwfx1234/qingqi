// nshpkg 独立引擎入口，统一 JSX 与模板插件的生命周期和宿主通道。
import { cleanup, effect, host, mount, signal, View } from "nsh";
import type { PluginContext, PluginDefinition } from "./types";
import { createPackageApi } from "./package-api";
import { announceReady, describeError } from "./package-protocol";
import { TemplateView } from "../host/TemplateView";

interface Session {
  id: string;
  featureId?: string;
  input?: string;
  form?: "inline" | "window";
  windowId?: string;
  height?: number;
}

export function mountPackagePlugin(plugin: PluginDefinition, descriptorUrl: string): void {
  if (!descriptorUrl.startsWith("asset:/")) throw new Error("插件描述必须为包内资源");
  const session = signal(host.params as unknown as Session);
  const bridge = createPackageApi(plugin.id, () => session().form ?? "inline");
  const stopSession = host.on<Session>("qingqi.session", (next) => session.set(next));
  // 包内模板回调也可从 SDK 获取当前插件的能力入口。
  (globalThis as unknown as { qingqi: typeof bridge.api }).qingqi = bridge.api;
  const context: PluginContext = {
    id: plugin.id,
    qingqi: bridge.api,
    get featureId() { return session().featureId ?? "open"; },
    get input() { return session().input ?? ""; },
    get inline() {
      return session().form === "window" ? null : {
        height: () => session().height ?? 420,
        input: () => session().input ?? "",
        setHeight: (height: number) => { void bridge.invoke("@context", ["setHeight", height]); },
        onInput: (cb: (text: string) => void) => bridge.subscribe("@context", ["onInput", cb]),
        detach: async () => { await bridge.invoke("@context", ["detach"]); },
      };
    },
    get window() {
      return session().form !== "window" ? null : {
        id: session().windowId ?? plugin.id,
        close: () => { void bridge.api.window.close(); },
        focus: () => {},
        attach: async () => { await bridge.invoke("@context", ["attach"]); },
      };
    },
    setNote(text) { host.post("qingqi.note", { text }); },
    setTitleExtra() {},
  };
  mount(() => {
    const content = signal<any>(null);
    let closed = false;
    cleanup(() => {
      closed = true;
      stopSession();
      void Promise.resolve(plugin.deactivate?.(context)).finally(() => bridge.dispose());
    });
    let activated = false;
    effect(() => {
      if (activated) return;
      activated = true;
      void (async () => {
        await plugin.activate?.(context);
        if (closed) return;
        if (plugin.render) content.set(await plugin.render(context));
        else if (plugin.template) {
          content.set(<TemplateContent plugin={plugin} context={context} />);
        } else throw new Error("插件缺少 render 或 template");
        if (!closed) announceReady(() => { if (!closed) host.post("qingqi.ready"); });
      })().catch((error) => host.post("qingqi.failure", describeError(error)));
    });
    return <View class="flex-1">{content()}</View>;
  });
}

function TemplateContent(props: { plugin: PluginDefinition; context: PluginContext }) {
  const code = () => props.context.featureId ?? Object.keys(props.plugin.template ?? {})[0];
  const handler = () => props.plugin.template?.[code()] ?? Object.values(props.plugin.template ?? {})[0];
  return <If when={handler()}>{(current) => <TemplateView
    handler={current()}
    action={{ code: code(), type: "text", payload: props.context.input }}
    input={props.context.input}
    subscribeInput={(cb) => props.context.inline?.onInput(cb) ?? (() => {})}
  />}</If>;
}
