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
  /** 当前接管了系统代理的网络服务名（界面展示 + 关闭时精确还原）。 */
  const proxyService = signal("");
  const proxyError = signal("");
  /** HTTPS 解密（MITM）是否开启。 */
  const httpsDecrypt = signal(false);

  /** 从插件自己的 store 恢复端口与「是否接管系统代理」。 */
  const loadSettings = async () => {
    const savedPort = await qingqi.store.get("port");
    if (typeof savedPort === "number" && savedPort > 0) port.set(savedPort);
    const savedProxy = await qingqi.store.get("systemProxy");
    if (typeof savedProxy === "boolean") systemProxy.set(savedProxy);
    const savedService = await qingqi.store.get("proxyService");
    if (typeof savedService === "string") proxyService.set(savedService);
  };

  /** 把一次状态查询写回界面；错误清空时同步清掉旧提示。 */
  const applyStatus = (status: { running: boolean; error?: string; httpsDecrypt?: boolean }) => {
    recording.set(status.running);
    proxyError.set(status.error ?? "");
    if (typeof status.httpsDecrypt === "boolean") httpsDecrypt.set(status.httpsDecrypt);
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
    await qingqi.store.set("port", status.port);
    notice.set(`代理已监听 127.0.0.1:${status.port}`);
  };

  /**
   * 挑一个可用的网络服务名：优先 Wi-Fi，否则取第一个未禁用的服务。
   * macOS 的 `networksetup -listallnetworkservices` 用行首 `*` 标记禁用项，
   * 且不同机器首个服务可能是 USB 网卡 / Thunderbolt，写死 "Wi-Fi" 会失败。
   */
  const detectService = async (): Promise<string> => {
    const result = await qingqi.proc.run("networksetup", ["-listallnetworkservices"], { timeoutMs: 5000 });
    if (result.code !== 0) throw new Error(result.stderr || "无法列出网络服务");
    const services = result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("*") && !line.startsWith("An asterisk"));
    return services.find((name) => /wi-?fi|wlan/i.test(name)) ?? services[0] ?? "";
  };

  /**
   * 接管 / 释放系统代理。开启时把 HTTP 与 HTTPS 代理都指向本机抓包端口；
   * 关闭时用「开启时记录的服务名」精确还原，避免中途切换网络服务后关错对象。
   */
  const toggleSystemProxy = async () => {
    const enable = !systemProxy();
    try {
      let service = proxyService();
      if (enable) {
        service = await detectService();
        if (!service) throw new Error("没有可用的网络服务");
      } else if (!service) {
        service = await detectService();
      }
      const actions = enable
        ? [
            ["-setwebproxy", service, "127.0.0.1", String(port())],
            ["-setsecurewebproxy", service, "127.0.0.1", String(port())],
          ]
        : [
            ["-setwebproxystate", service, "off"],
            ["-setsecurewebproxystate", service, "off"],
          ];
      for (const args of actions) {
        const result = await qingqi.proc.run("networksetup", args, { timeoutMs: 5000 });
        if (result.code !== 0) throw new Error(result.stderr || `networksetup ${args[0]} 失败`);
      }
      systemProxy.set(enable);
      proxyService.set(enable ? service : "");
      await qingqi.store.set("systemProxy", enable);
      await qingqi.store.set("proxyService", enable ? service : "");
      await qingqi.store.set("port", port());
      notice.set(
        enable
          ? `系统代理（${service}）已指向 127.0.0.1:${port()}`
          : `系统代理（${service}）已关闭`
      );
    } catch (error) {
      // 失败不改动界面状态：宁可显示「未接管」，也不能让用户以为已经代理了。
      notice.set(
        `自动配置系统代理失败：${messageOf(error)}；可在「系统设置 › 网络 › 代理」手动指向 127.0.0.1:${port()}`
      );
    }
  };

  /** 复制代理地址，方便手动填进系统 / 应用代理。 */
  const copyProxy = async () => {
    await qingqi.clipboard.writeText(`127.0.0.1:${port()}`);
    notice.set("已复制代理地址");
  };

  /** 开关 HTTPS 解密：只改引擎状态，是否真能解密取决于 CA 是否已被系统信任。 */
  const toggleHttps = async () => {
    const next = !httpsDecrypt();
    await qingqi.engines.capture.setHttpsDecrypt(next);
    httpsDecrypt.set(next);
    notice.set(
      next
        ? "HTTPS 解密已开启：请先安装并信任 CA 证书（见「导出 CA」），否则浏览器会报证书错误"
        : "HTTPS 解密已关闭，CONNECT 恢复为原样隧道"
    );
  };

  /** 导出 CA 证书到下载目录并定位，供用户手动安装到钥匙串并设为信任。 */
  const exportCa = async () => {
    try {
      const pem = await qingqi.engines.capture.caPem();
      const paths = await qingqi.app.paths();
      const target = `${paths.downloads}/qingqi-capture-ca.cer`;
      await qingqi.fs.mkdir(paths.downloads);
      await qingqi.fs.write(target, pem);
      notice.set(`CA 证书已导出到 ${target}，请在钥匙串中安装并设为「始终信任」`);
      await qingqi.app.revealInFolder(target);
    } catch (error) {
      notice.set(`导出 CA 失败：${messageOf(error)}`);
    }
  };

  return {
    recording,
    port,
    systemProxy,
    proxyService,
    proxyError,
    httpsDecrypt,
    loadSettings,
    applyStatus,
    toggleRecording,
    toggleSystemProxy,
    copyProxy,
    toggleHttps,
    exportCa,
  };
}

/** 统一取出错误信息。 */
function messageOf(error: unknown): string {
  return (error as { message?: string })?.message ?? String(error);
}

/** 代理模型类型。 */
export type CaptureProxyModel = ReturnType<typeof useCaptureProxy>;
