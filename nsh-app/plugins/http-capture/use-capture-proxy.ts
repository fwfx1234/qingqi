// 抓包代理关注点：本地代理启停、系统代理接管、端口与错误状态。
//
// 不直接轮询记录列表；`useCapture` 负责把状态、记录与规则串成一次 refresh。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { Qingqi } from "../../src/sdk/types";

/** 代理模型：在 `useCapture` 里调用一次。 */
export function useCaptureProxy(qingqi: Qingqi, notice: Signal<string>) {
  const recording = signal(false);
  const port = signal(8899);
  const systemProxy = signal(false);
  const proxyError = signal("");

  /** 从插件自己的 store 恢复端口与「是否接管系统代理」。 */
  const loadSettings = async () => {
    const savedPort = await qingqi.store.get("port");
    if (typeof savedPort === "number" && savedPort > 0) port.set(savedPort);
    const savedProxy = await qingqi.store.get("systemProxy");
    if (typeof savedProxy === "boolean") systemProxy.set(savedProxy);
  };

  /** 把一次状态查询写回界面。 */
  const applyStatus = (status: { running: boolean; error?: string }) => {
    recording.set(status.running);
    if (status.error) proxyError.set(status.error);
  };

  /** 启停代理；成功后由 model 统一刷新记录与规则。 */
  const toggleRecording = async () => {
    if (recording()) {
      await qingqi.engines.capture.stop();
      notice.set("已停止代理，记录保留");
      return;
    }
    const status = await qingqi.engines.capture.start(port());
    if (!status.running) {
      proxyError.set(status.error || "代理启动失败");
      notice.set("代理启动失败");
      return;
    }
    proxyError.set("");
    // 端口被占用时 Rust 会顺延到相邻空闲端口，界面要显示实际监听值。
    port.set(status.port);
    notice.set(`代理已监听 127.0.0.1:${status.port}`);
  };

  /** 接管 / 释放系统代理（macOS networksetup）。 */
  const toggleSystemProxy = async () => {
    const next = !systemProxy();
    const enable = next;
    const actions = enable
      ? [
          ["-setwebproxy", "Wi-Fi", "127.0.0.1", String(port())],
          ["-setsecurewebproxy", "Wi-Fi", "127.0.0.1", String(port())],
        ]
      : [
          ["-setwebproxystate", "Wi-Fi", "off"],
          ["-setsecurewebproxystate", "Wi-Fi", "off"],
        ];
    try {
      for (const args of actions) {
        await qingqi.proc.run("networksetup", args, { timeoutMs: 5000 });
      }
      systemProxy.set(next);
      await qingqi.store.set("systemProxy", next);
      await qingqi.store.set("port", port());
      notice.set(enable ? "系统代理已指向本机抓包端口" : "系统代理已关闭");
    } catch {
      systemProxy.set(false);
      notice.set("自动配置系统代理失败；请在「系统设置 › 网络 › 代理」中手动指向 127.0.0.1:" + port());
    }
  };

  const copyProxy = async () => {
    await qingqi.clipboard.writeText(`127.0.0.1:${port()}`);
    notice.set("已复制代理地址");
  };

  return {
    recording,
    port,
    systemProxy,
    proxyError,
    loadSettings,
    applyStatus,
    toggleRecording,
    toggleSystemProxy,
    copyProxy,
  };
}

/** 代理模型类型。 */
export type CaptureProxyModel = ReturnType<typeof useCaptureProxy>;
