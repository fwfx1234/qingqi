// 临时探针：打印启动器首屏与若干查询的结果，定位「查不到东西」。
import { open, test } from "nsh/test";

test("启动器搜索探针", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 940, height: 660 });
  await new Promise((r) => setTimeout(r, 4000));
  console.log("[probe] 首屏:", app.texts().slice(0, 40).join(" | "));
  for (const query of ["微信", "safari", "终端", "下载", "剪贴板", "任务"]) {
    await app.type("text:输入命令或搜索", query);
    await new Promise((r) => setTimeout(r, 600));
    console.log(`[probe] 查询「${query}」:`, app.texts().slice(0, 30).join(" | "));
  }
});
