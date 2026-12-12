// 代理引擎：通过 networksetup 开关 macOS 系统 Web / 安全 Web 代理。
import { run as runCommand } from "process";

let proxyOn = false;

async function systemProxy(enable: boolean, port: number): Promise<void> {
  const host = "127.0.0.1";
  const service = "Wi-Fi";
  if (enable) {
    await runCommand("networksetup", ["-setwebproxy", service, host, String(port)]);
    await runCommand("networksetup", ["-setsecurewebproxy", service, host, String(port)]);
  } else {
    await runCommand("networksetup", ["-setwebproxystate", service, "off"]);
    await runCommand("networksetup", ["-setsecurewebproxystate", service, "off"]);
  }
}

export const proxyEngine = {
  async status(): Promise<{ enabled: boolean; host: string; port: number }> {
    return { enabled: proxyOn, host: "127.0.0.1", port: 8899 };
  },
  async enable(opts?: { port?: number }): Promise<void> {
    await systemProxy(true, opts?.port ?? 8899);
    proxyOn = true;
  },
  async disable(): Promise<void> {
    await systemProxy(false, 8899);
    proxyOn = false;
  },
};
