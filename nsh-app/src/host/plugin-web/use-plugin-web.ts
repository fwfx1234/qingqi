// 插件 WebView 的宿主侧桥接：加载状态、能力调用回包、标题摘要与会话注入。
//
// 协议解析在 ./protocol，视图只在 PluginWeb.tsx 里组合。
import { signal } from "nsh";
import type { WebViewRef } from "nsh";
import { cachedHostApi } from "../../sdk/host-api";
import type { PluginContext } from "../../sdk/types";
import {
  describeError,
  parseMessage,
  resolve,
  sessionOf,
  sessionScript,
  settleScript,
  type CallMessage,
} from "./protocol";

/** 插件 WebView 桥接模型。 */
export function usePluginWeb(props: {
  id: string;
  /** 静态服务根地址（`http://127.0.0.1:端口`）。 */
  base: string;
  /** 入口相对路径。 */
  entry: string;
  /** 宿主注入的插件上下文（提供 input / form / setNote）。 */
  ctx: PluginContext;
}) {
  const status = signal("加载中…");
  const note = signal("");
  let node: WebViewRef | null = null;

  const origin = props.base;
  const url = `${props.base}/${props.id}/${props.entry.replace(/^\/+/, "")}`;

  /** 宿主 → 页面：调用页面里的全局函数。 */
  const call = (script: string) => {
    if (!node) return;
    node.evaluate(script).catch(() => {
      // 页面还没就绪或已销毁，忽略。
    });
  };

  /** 处理一次能力调用：解析路径、执行、回包。 */
  const handleCall = async (message: CallMessage) => {
    // 复用运行时缓存的宿主 API：每次能力调用新建对象会让闭包随调用次数堆积。
    const api = cachedHostApi(props.id);
    const fn = resolve(api, message.path);
    if (!fn) {
      call(
        settleScript({
          seq: message.seq,
          ok: false,
          error: { code: "E_UNSUPPORTED", message: `宿主没有能力：${message.path}` },
        })
      );
      return;
    }
    try {
      const value = await fn(...(message.args ?? []));
      call(settleScript({ seq: message.seq, ok: true, value: value ?? null }));
    } catch (error) {
      call(settleScript({ seq: message.seq, ok: false, error: describeError(error) }));
    }
  };

  /** 页面就绪后把会话信息与主题推进去。 */
  const pushSession = () => {
    call(sessionScript(sessionOf(props.id, props.ctx)));
  };

  const onLoad = () => {
    status.set("");
    pushSession();
  };

  const onError = (event: { message: string }) => status.set(`加载失败：${event.message}`);

  const onMessage = (data: string) => {
    const message = parseMessage(data);
    if (!message) return;
    if (message.kind === "call") {
      void handleCall(message);
      return;
    }
    const text = (message.text ?? "").slice(0, 120);
    note.set(text);
    props.ctx.setNote(text);
  };

  return {
    status,
    note,
    url,
    origin,
    onLoad,
    onError,
    onMessage,
    setNode: (ref: WebViewRef | null) => {
      node = ref;
    },
  };
}
