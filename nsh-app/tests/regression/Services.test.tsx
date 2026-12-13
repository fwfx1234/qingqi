// 后台服务与软件索引回归测试。
import { expect, open, test } from "nsh/test";
import { definePlugin } from "../../src/sdk";
import { backgroundServices, stopBackgroundServices, syncBackgroundServices } from "../../src/core/runtime";
import { appIndex, matchApps, normalizeQuery, setAppIndexForTest } from "../../src/core/app-index";

test("后台服务启动时激活且幂等，退出时清理", () => {
  let starts = 0;
  let stops = 0;
  const def = definePlugin({
    id: "com.qingqi.test.background",
    manifest: { name: "测试后台服务", description: "", icon: "zap", background: true },
    startBackground() {
      starts += 1;
    },
    stopBackground() {
      stops += 1;
    },
  });
  syncBackgroundServices([def]);
  syncBackgroundServices([def]);
  expect(starts).toBe(1);
  const status = backgroundServices().find((item) => item.pluginId === def.id);
  expect(status?.running).toBe(true);
  stopBackgroundServices();
  expect(stops).toBe(1);
  expect(backgroundServices().length).toBe(0);
});

test("声明 background 的插件即使没有 startBackground 也回退 activate", () => {
  let activations = 0;
  let deactivations = 0;
  const def = definePlugin({
    id: "com.qingqi.test.background-fallback",
    manifest: { name: "回退后台服务", description: "", icon: "zap", form: "background" },
    activate() {
      activations += 1;
    },
    deactivate() {
      deactivations += 1;
    },
  });
  syncBackgroundServices([def]);
  syncBackgroundServices([def]);
  expect(activations).toBe(1);
  stopBackgroundServices();
  expect(deactivations).toBe(1);
});

test("软件索引支持别名、拼音与使用记录排序", () => {
  const original = appIndex();
  setAppIndexForTest([
    {
      name: "微信",
      path: "/Applications/WeChat.app",
      bundleId: "com.tencent.xin",
      aliases: ["WeChat"],
      iconLetter: "微",
      pinyin: "weixin",
      search: "微信 wechat wx weixin comtencentxin",
    },
    {
      name: "Safari",
      path: "/Applications/Safari.app",
      bundleId: "com.apple.Safari",
      aliases: ["Safari浏览器"],
      iconLetter: "S",
      pinyin: "",
      search: "safari comapplesafari",
    },
  ]);
  expect(normalizeQuery("Visual Studio-Code")).toBe("visualstudiocode");
  const byAlias = matchApps("wechat");
  expect(byAlias.length).toBe(1);
  expect(byAlias[0].name).toBe("微信");
  const byPinyin = matchApps("wx");
  expect(byPinyin.length).toBe(1);
  expect(byPinyin[0].path).toBe("/Applications/WeChat.app");
  expect(matchApps("saf")[0].name).toBe("Safari");
  // 空查询返回全部（默认页要用）。
  expect(matchApps("").length).toBe(2);
  setAppIndexForTest(original);
});

test("启动器能搜到系统已安装应用", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "safari");
  await app.waitUntil(() => app.texts().some((value) => value.includes("Safari") && value.includes("应用 ·")), {
    timeout: 8000,
  });
});

test("剪贴板后台监听在窗口未打开时就采集", async () => {
  const text = "后台服务采集验证-20261208";
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660, clipboard: text });
  await app.waitFor("剪贴板历史");
  // 采集服务随宿主启动，与窗口无关：此刻还没有剪贴板窗口。
  expect(app.windowIds().some((id) => id.includes("clipboard"))).toBe(false);
  // 打开窗口，历史里已经有那条记录——证明它是在窗口外采到的。
  await app.type("text:输入命令或搜索", "剪贴板历史");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.texts().some((value) => value.includes(text)), { timeout: 6000 });
});
