// 插件 WebView 宿主：把下载来的插件页面嵌进内联画布 / 独立窗口。
//
// 分工：页面只负责画界面，能力全部经 postMessage 回到宿主 `createHostApi(id)`，
// 结果用 `evaluate` 注入 `window.__qingqiSettle(...)`。协议见 docs/distribution.md §4。
import { Text, View, WebView, signal } from "nsh";
import type { WebViewRef } from "nsh";
import { createHostApi, isHostError } from "../sdk/host-api";
import type { PluginContext } from "../sdk/types";

/** 插件发来的一次能力调用。 */
interface CallMessage {
  kind: "call";
  /** 请求序号，宿主原样带回。 */
  seq: number;
  /** 点号路径，例如 `media.image.probe`。 */
  path: string;
  /** 位置参数。 */
  args?: unknown[];
}

/** 插件发来的一次界面事件（标题栏摘要等）。 */
interface NoteMessage {
  kind: "note";
  text?: string;
}

/** 宿主注入页面的会话信息。 */
interface SessionPayload {
  /** 启动器带入的搜索词。 */
  input: string;
  /** 当前形态：内联画布或独立窗口。 */
  form: "inline" | "window";
  /** 插件 id。 */
  id: string;
  /** 主题色（青瓷），页面自绘时用得到。 */
  accent: string;
}

/** 把点号路径解析成宿主 API 上的函数，并绑定正确的 `this`。 */
function resolve(api: unknown, path: string): ((...args: unknown[]) => unknown) | null {
  const parts = path.split(".");
  let target: unknown = api;
  for (let index = 0; index < parts.length; index += 1) {
    if (target === null || target === undefined) return null;
    const holder = target as Record<string, unknown>;
    const next = holder[parts[index]];
    if (next === undefined) return null;
    if (index === parts.length - 1) {
      return typeof next === "function" ? (next as (...args: unknown[]) => unknown).bind(holder) : null;
    }
    target = next;
  }
  return null;
}

/** 把异常整理成页面能显示的 `{code, message}`。 */
function describeError(error: unknown): { code: string; message: string } {
  if (isHostError(error)) return { code: error.code, message: error.message };
  if (error instanceof Error) return { code: "E_INTERNAL", message: error.message };
  return { code: "E_INTERNAL", message: String(error) };
}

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
    const api = createHostApi(props.id);
    const fn = resolve(api, message.path);
    if (!fn) {
      call(
        `window.__qingqiSettle(${JSON.stringify({
          kind: "settle",
          seq: message.seq,
          ok: false,
          error: { code: "E_UNSUPPORTED", message: `宿主没有能力：${message.path}` },
        })})`
      );
      return;
    }
    try {
      const value = await fn(...(message.args ?? []));
      call(
        `window.__qingqiSettle(${JSON.stringify({ kind: "settle", seq: message.seq, ok: true, value: value ?? null })})`
      );
    } catch (error) {
      call(
        `window.__qingqiSettle(${JSON.stringify({ kind: "settle", seq: message.seq, ok: false, error: describeError(error) })})`
      );
    }
  };

  /** 页面就绪后把会话信息与主题推进去。 */
  const pushSession = () => {
    const payload: SessionPayload = {
      input: props.ctx.input ?? "",
      form: props.ctx.window ? "window" : "inline",
      id: props.id,
      accent: "#3E7C74",
    };
    call(`window.__qingqiSession && window.__qingqiSession(${JSON.stringify(payload)})`);
  };

  return (
    <View class="flex-1 flex-col">
      <WebView
        class="flex-1"
        src={url}
        allowOrigin={origin}
        incognito
        scrollable
        injectedJavaScript={`window.__QINGQI_HOST__ = true;`}
        onLoad={() => {
          status.set("");
          pushSession();
        }}
        onError={(event) => status.set(`加载失败：${event.message}`)}
        onMessage={(event) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(event.data);
          } catch {
            return; // 非 JSON 消息忽略（页面日志之类）。
          }
          const message = parsed as CallMessage | NoteMessage;
          if (message.kind === "call") {
            void handleCall(message);
            return;
          }
          if (message.kind === "note") {
            const text = (message.text ?? "").slice(0, 120);
            note.set(text);
            props.ctx.setNote(text);
          }
        }}
        ref={(ref) => {
          node = ref;
        }}
      />
      {status() ? (
        <View class="absolute inset-0 items-center justify-center gap-1">
          <Text class="text-[12px] leading-[17px] text-ink-2">{status()}</Text>
          <Text class="text-[11px] leading-[16px] text-ink-3">{props.entry}</Text>
        </View>
      ) : null}
    </View>
  );
}
