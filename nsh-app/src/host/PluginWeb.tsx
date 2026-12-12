// 插件 WebView 宿主：把下载来的插件页面嵌进内联画布 / 独立窗口。
//
// 分工：页面只负责画界面，能力全部经 postMessage 回到宿主 `createHostApi(id)`，
// 结果用 `evaluate` 注入 `window.__qingqiSettle(...)`。协议见 docs/distribution.md §4。
// 本文件只负责 WebView 的挂载与加载态；桥接逻辑在 ./plugin-web/。
import { Text, View, WebView } from "nsh";
import type { PluginContext } from "../sdk/types";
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
}) {
  const bridge = usePluginWeb(props);

  return (
    <View class="flex-1 flex-col">
      <WebView
        class="flex-1"
        src={bridge.url}
        allowOrigin={bridge.origin}
        incognito
        scrollable
        injectedJavaScript={`window.__QINGQI_HOST__ = true;`}
        onLoad={bridge.onLoad}
        onError={bridge.onError}
        onMessage={(event) => bridge.onMessage(event.data)}
        ref={bridge.setNode}
      />
      {bridge.status() ? (
        <View class="absolute inset-0 items-center justify-center gap-1">
          <Text class="text-[12px] leading-[17px] text-ink-2">{bridge.status()}</Text>
          <Text class="text-[11px] leading-[16px] text-ink-3">{props.entry}</Text>
        </View>
      ) : null}
    </View>
  );
}
