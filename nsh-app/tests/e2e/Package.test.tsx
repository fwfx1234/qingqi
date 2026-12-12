// 先在仓库根目录运行 npm run plugins -- --probe。
// 此测试必须在 macOS 原生后端运行，覆盖独立引擎 → 宿主 API → Rust 二维码引擎。
import { expect, open, test } from "nsh/test";
import { DEFAULT_PREFS } from "../../src/core/prefs";

test("nshpkg 签名验证默认关闭", () => {
  expect(DEFAULT_PREFS.verifyPluginSignatures).toBe(false);
});

test("nshpkg 原生视图完成宿主 RPC", async () => {
  const app = await open("../fixtures/package-host.tsx", { platform: "macos", width: 700, height: 500 });
  await app.waitUntil(() => app.texts().some((text) => text.includes("native-package-ok")), { timeout: 30000 });
  expect(app.texts().some((text) => text.includes("native-package-ok 0.9.2"))).toBe(true);
});

// 先构建 npm run plugins -- --out /tmp/qingqi-packages-test。
const plugins = ["anti-peeping", "api-debugger", "display-optimizer", "download-manager", "http-capture", "image-compress", "json-parser", "qr-code", "quick-launch", "sample-template", "ssh"];
for (const plugin of plugins) {
  test(`nshpkg 安装并启动 ${plugin}`, async () => {
    const id = `com.qingqi.${plugin}`;
    const app = await open("../fixtures/package-host.tsx", {
      platform: "macos", width: 1000, height: 700,
      host: { params: { id, file: `/tmp/qingqi-packages-test/${id}-1.0.0.nshpkg`, featureId: plugin === "sample-template" ? "convert" : "open", input: "1700000000" } },
    });
    await app.waitUntil(() => app.texts().some((text) => text.includes(`package-ready ${id}`)), { timeout: 15000 });
    expect(app.texts().some((text) => text.includes("加载失败"))).toBe(false);
    app.dispose();
  });
}
