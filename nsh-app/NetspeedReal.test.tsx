// 临时探针：走真实 Window.open 打开网速弹窗，等曲线攒够点数再截图。
import { open, test } from "nsh/test";

test("截取网速弹窗（真实路径）", async () => {
  const app = await open("./tests/netspeed-real-probe.tsx", { platform: "macos", width: 500, height: 300 });
  await new Promise((r) => setTimeout(r, 12000));
  try {
    await app.window("net-speed").screenshot("/tmp/qingqi-netspeed-real.png");
    console.log("[probe] 截图完成");
  } catch (error) {
    console.log("[probe] 截图失败", String(error));
  }
});
