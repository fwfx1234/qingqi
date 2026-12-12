// 每次挂载创建独立 NSH 引擎，原生组件持有包与请求生命周期。
import { cleanup, nativeComponent, platform, signal, Text, View } from "nsh";
import type { NativeComponentRef } from "nsh";
import { PackagePlugins } from "qingqi-native";
import type { PluginContext } from "../sdk/types";
import { createPackageRpc, type PackageRequest } from "./package-rpc";
import { prefs } from "../core/prefs";
import { paths } from "../core/paths";
import { finishOpen, markOpen } from "../core/perf";
import { describeError } from "../sdk/package-protocol";

function sessionOf(id: string, ctx: PluginContext) {
  return { id, featureId: ctx.featureId ?? "open", input: ctx.input, form: ctx.window ? "window" as const : "inline" as const,
    windowId: ctx.window?.id, height: ctx.inline?.height() };
}

const PackageSurface = nativeComponent<
  { session: ReturnType<typeof sessionOf> },
  { request: { seq: string; path: string; args: unknown[] }; ready: {}; note: { text?: string }; failure: { message: string } }
>("qingqi.package", { props: ["session"], events: ["request", "ready", "note", "failure"] });

export function PluginPackage(props: { id: string; ctx: PluginContext; onReady?: () => void }) {
  // 加载层从挂载起就盖住原生视图，避免首帧白/黑闪；文字提示延迟出现，
  // 让 60ms 级的热打开不再闪一下「加载中…」。
  const status = signal("");
  const done = signal(false);
  markOpen(props.id, "mount");
  let node: NativeComponentRef | undefined;
  let closed = false;
  let loading = false;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const hintTimer = setTimeout(() => {
    if (!closed && !done()) status.set("加载中…");
  }, 150);
  const rpc = createPackageRpc(props.ctx, (event) => { if (!closed) node?.command("callback", event); });
  cleanup(() => {
    closed = true;
    clearTimeout(hintTimer);
    rpc.dispose();
    if (readyTimer) clearTimeout(readyTimer);
  });

  const load = async (ref: NativeComponentRef) => {
    node = ref;
    if (loading) return;
    loading = true;
    try {
      markOpen(props.id, "prepare-start");
      const result = await PackagePlugins.prepare(paths.plugins, props.id, prefs().verifyPluginSignatures);
      markOpen(props.id, "prepare");
      if (!result.ok) throw new Error(result.error);
      const { token } = JSON.parse(result.data) as { token: string };
      if (closed) { PackagePlugins.discard(token); return; }
      readyTimer = setTimeout(() => status.set("插件启动超时，请关闭后重新打开"), 30000);
      ref.command("load", token);
      markOpen(props.id, "load");
    } catch (error) {
      clearTimeout(hintTimer);
      finishOpen(props.id, "error");
      if (!closed) status.set(`加载失败：${describeError(error).message}`);
    }
  };

  const request = async (message: PackageRequest) => {
    try {
      const value = await rpc.call(message);
      if (!closed) node?.command("settle", { seq: message.seq, ok: true, value });
    } catch (error) {
      if (!closed) node?.command("settle", { seq: message.seq, ok: false, error: describeError(error) });
    }
  };

  if (platform.os !== "macos") return <Text>当前原生插件容器支持 macOS</Text>;
  return (
    <View class="relative flex-1 bg-background">
      <PackageSurface
        class="flex-1"
        session={sessionOf(props.id, props.ctx)}
        ref={(ref) => void load(ref)}
        onRequest={(message) => void request(message)}
        onReady={() => {
          if (readyTimer) clearTimeout(readyTimer);
          clearTimeout(hintTimer);
          done.set(true);
          status.set("");
          markOpen(props.id, "ready");
          finishOpen(props.id, "ready");
          node?.command("accept");
          props.onReady?.();
        }}
        onNote={({ text }) => props.ctx.setNote(text ?? "")}
        onFailure={({ message }) => {
          if (readyTimer) clearTimeout(readyTimer);
          clearTimeout(hintTimer);
          finishOpen(props.id, "error", message);
          status.set(`加载失败：${message}`);
        }}
      />
      {!done() ? <View class="absolute inset-0 items-center justify-center bg-background">
        {status() ? <Text class="text-[12px] text-ink-3">{status()}</Text> : null}
      </View> : null}
    </View>
  );
}
