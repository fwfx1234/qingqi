// 插件在 WebView 里的宿主 API：`qingqi.*` 全部转发给宿主。
//
// 协议（与 src/host/PluginWeb.tsx 对称）：
//   插件 → 宿主：`nsh.postMessage({kind:"call", seq, path, args})`
//   宿主 → 插件：`__qingqiSettle({kind:"settle", seq, ok, value|error})`
//   宿主 → 插件：`__qingqiSession({input, form, id, accent})`（页面就绪后推一次）
//
// 关键细节：`nsh package --target web` 产出的应用会在**同源 `about:blank` iframe** 里
// 跑业务代码（`window.self === window` 但 `location.href === "about:blank"`），而宿主注入的
// `window.nsh` 挂在**父窗口**上。所以通道要沿 `self → parent → top` 找，回包入口也要同时挂到
// 父窗口（同源，可直接赋值），否则宿主的 `evaluate("__qingqiSettle(…)")` 找不到它。
//
// 这样插件代码不区分「跑在宿主里」还是「跑在 WebView 里」：类型都是 `Qingqi`。
import type { PluginContext, Qingqi } from "./types";

/** 一扇窗口上的宿主通道（由 nsh 的 WebView 注入）。 */
interface HostChannel {
  /** 把一条消息交给宿主。 */
  postMessage(data: string): void;
}

/** 一次待回包的能力调用。 */
interface Pending {
  /** 宿主回了成功值。 */
  resolve(value: unknown): void;
  /** 宿主回了错误。 */
  reject(error: unknown): void;
}

let sequence = 0;
const pending = new Map<number, Pending>();
const session = { input: "", form: "inline", id: "", accent: "#3E7C74" };

/** 当前窗口；沙箱里可能没有 `globalThis.parent`，统一按可选处理。 */
function scope(): Record<string, unknown> {
  return globalThis as unknown as Record<string, unknown>;
}

/** 依次尝试本窗口、父窗口、顶层窗口；跨域窗口取值会抛，按不存在处理。 */
function windows(): Record<string, unknown>[] {
  const self = scope();
  const found: Record<string, unknown>[] = [self];
  for (const key of ["parent", "top"]) {
    try {
      const other = (self as { [k: string]: unknown })[key] as Record<string, unknown> | undefined;
      if (other && other !== self && !found.includes(other)) found.push(other);
    } catch {
      // 跨域窗口：拿不到，跳过。
    }
  }
  return found;
}

/** 找到宿主通道：优先本窗口注入的 `nsh`，再向上找父窗口 / 顶层窗口。 */
function channel(): HostChannel | null {
  for (const win of windows()) {
    const nsh = win.nsh as HostChannel | undefined;
    if (nsh && typeof nsh.postMessage === "function") return nsh;
  }
  return null;
}

/** 发一条消息给宿主；通道不存在时静默丢弃（宿主没挂 WebView 的场景）。 */
function post(payload: unknown): void {
  const host = channel();
  if (!host) return;
  try {
    host.postMessage(JSON.stringify(payload));
  } catch {
    // 页面正在卸载：丢弃即可。
  }
}

/** 调一次宿主能力，等宿主回包。 */
function invoke(path: string, args: unknown[]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const seq = sequence++;
    pending.set(seq, { resolve, reject });
    post({ kind: "call", seq, path, args });
  });
}

/** 用 Proxy 造任意深度的命名空间：访问属性得到下一层，调用得到一次 RPC。 */
function namespace(path: string[]): unknown {
  const call = (...args: unknown[]) => invoke(path.join("."), args);
  return new Proxy(call as unknown as object, {
    get(_target, property) {
      if (typeof property === "symbol" || property === "then" || property === "toJSON") return undefined;
      return namespace([...path, String(property)]);
    },
    apply(_target, _this, args) {
      return invoke(path.join("."), args as unknown[]);
    },
  });
}

/** 装好回包入口（本窗口 + 父窗口 + 顶层窗口）；插件入口调用一次即可。 */
export function installWebBridge(): void {
  const settle = (payload: { seq: number; ok: boolean; value?: unknown; error?: unknown }) => {
    const entry = pending.get(payload.seq);
    if (!entry) return;
    pending.delete(payload.seq);
    if (payload.ok) entry.resolve(payload.value ?? null);
    else entry.reject(payload.error ?? { code: "E_INTERNAL", message: "宿主未给出原因" });
  };
  const applySession = (payload: { input?: string; form?: string; id?: string; accent?: string }) => {
    session.input = payload.input ?? "";
    session.form = payload.form === "window" ? "window" : "inline";
    session.id = payload.id ?? "";
    session.accent = payload.accent ?? session.accent;
  };
  for (const win of windows()) {
    try {
      win.__qingqiSettle = settle;
      win.__qingqiSession = applySession;
    } catch {
      // 跨域窗口写不进去：宿主 evaluate 只作用在本页，本页一定有。
    }
  }
}

/**
 * 告诉宿主「界面已经画出第一帧」。
 *
 * 宿主在收到之前一直盖着不透明的加载层：页面自己的背景是纯白/纯黑，
 * 先露出来再被应用内容替换，就是打开插件时那一下闪。
 *
 * 等两帧而不是 mount 完立刻发，让 nsh 的首次布局/绘制先落到屏幕上。
 */
export function announceReady(): void {
  const raf = (globalThis as { requestAnimationFrame?: (callback: () => void) => number })
    .requestAnimationFrame;
  if (typeof raf !== "function") {
    setTimeout(() => post({ kind: "ready" }), 0);
    return;
  }
  raf(() => raf(() => post({ kind: "ready" })));
}

/**
 * 造一个 web 形态的插件上下文：`qingqi` 走桥，`input` / `form` 由宿主推过来。
 * @param id 插件 id（宿主用它决定能力归属）。
 * @returns 与原生形态同形状的 `PluginContext`。
 */
export function createWebContext(id: string): PluginContext {
  return {
    qingqi: namespace([]) as Qingqi,
    id,
    get input() {
      return session.input;
    },
    inline: null,
    window: null,
    setNote(text: string) {
      post({ kind: "note", text });
    },
    setTitleExtra() {
      // 内联形态没有标题栏动作区，web 插件忽略即可。
    },
  };
}
