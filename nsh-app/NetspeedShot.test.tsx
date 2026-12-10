// 临时探针：截网速弹窗，核对曲线与圆角。
import { open, test } from "nsh/test";

test("截取网速探针", async () => {
  const app = await open("./tests/netspeed-probe.tsx", { platform: "macos", width: 380, height: 330 });
  await new Promise((r) => setTimeout(r, 1200));
  try {
    await app.screenshot("/tmp/qingqi-netspeed-probe.png");
    console.log("[probe] 截图完成 /tmp/qingqi-netspeed-probe.png");
  } catch (error) {
    console.log("[probe] 截图失败", String(error));
  }
});
