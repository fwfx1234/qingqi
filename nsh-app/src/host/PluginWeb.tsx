// 插件 WebView 宿主：把下载来的插件页面嵌进内联画布 / 独立窗口。
//
// 分工：页面只负责画界面，能力全部经 postMessage 回到宿主 `createHostApi(id)`，
// 结果用 `evaluate` 注入 `window.__qingqiSettle(...)`。协议见 docs/distribution.md §4。
// 本文件只负责 WebView 的挂载与加载态；桥接逻辑在 ./plugin-web/。
import { Text, View, WebView } from "nsh";
import type { PluginContext } from "../sdk/types";
import { Icon, type IconName } from "../ui/Icon";
import { usePluginWeb } from "./plugin-web/use-plugin-web";

/** 插件页面的容器与桥。`entry` 是相对插件目录的入口（通常是 `web/index.html`）。 */
export function PluginWeb(props: {
  /** 插件 id。 */
  id: string;
  /** 静态服务根地址（`http://127.0.0.1:端口`）。 */
  base: string;
  /** 入口相对路径。 */
  entry: string;
  /** 宿主注入的插件上下文（提供 input / form / setNote）。 */
  ctx: PluginContext;
  /** 加载层用的插件名与图标。 */
  label?: string;
  icon?: string;
}) {
  const bridge = usePluginWeb(props);

  return (
    <View class="relative flex-1 flex-col overflow-hidden bg-background">
      <WebView
        class="flex-1"
        // 页面自己的 html/body 在明暗主题下是一块纯白/纯黑底；首帧前先别让它露出来，
        // 由下面的加载层盖住，等页面报告 ready 再一起换掉，避免打开时闪白/闪黑。
        style={{ opacity: bridge.ready() ? 1 : 0 }}
        src={bridge.url}
        allowOrigin={bridge.origin}
        // 不启用 incognito：nsh 会在空闲时预热一个 WKWebView，只有非 incognito
        // 的 WebView 才能直接复用它；同时插件页的资源缓存也能跨打开复用。
        scrollable
        injectedJavaScript={`window.__QINGQI_HOST__ = true;`}
        onLoad={bridge.onLoad}
        onError={bridge.onError}
        onMessage={(event) => bridge.onMessage(event.data)}
        ref={bridge.setNode}
      />
      {!bridge.ready() ? (
        <View class="absolute inset-0 flex-col items-center justify-center gap-2 bg-background px-6">
          <Icon name={(props.icon as IconName) ?? "zap"} size={28} />
          <Text class="text-[13px] font-semibold text-foreground">{props.label ?? "插件"}</Text>
          <Text class="text-[11px] leading-[16px] text-ink-3">{bridge.status()}</Text>
        </View>
      ) : null}
    </View>
  );
}
