import { open, test } from "nsh/test";

test("nsh web 插件：消息通道", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 940, height: 700 });
  await app.type("text:输入命令或搜索", "workbench");
  await app.press("text:插件工作台");
  await app.waitFor("安装插件包");
  await app.type("id:web-plugin-source", "/tmp/bridge.nshplug");
  await app.press("id:web-plugin-install");
  await app.waitFor("已安装");
  await app.window("plugin:com.qingqi.workbench").pressClose();
  await app.type("text:输入命令或搜索", "bridge");
  await app.press("text:桥探针");
  await new Promise((r) => setTimeout(r, 3500));
  await app.press("text:在独立窗口打开").catch(() => {});
  await new Promise((r) => setTimeout(r, 3000));
  const texts = app.texts();
  console.log("bridge ok:", texts.some((t) => t.includes("nsh-web-bridge-ok")), "| missing:", texts.some((t) => t.includes("nsh-web-bridge-missing")));
  console.log("head:", texts.slice(0, 5).join(" | "));
});
