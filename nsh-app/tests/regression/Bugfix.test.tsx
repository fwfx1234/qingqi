// 回归测试：用户报告的快捷键 / Esc / 托盘 / 毛玻璃相关 bug。
import { expect, open, test } from "nsh/test";
import { DEFINITIONS, definitionOf } from "../../src/core/registry";
import { windowFullscreenMode } from "../../src/core/runtime/windows";

test("默认插件窗口不进其他 App 全屏，只有剪贴板显式开启", () => {
  // 启动器窗口由 App.tsx 直接声明 workspaces="all"；插件窗口走 openPluginWindow。
  const clipboard = definitionOf("com.qingqi.clipboard");
  const quickLaunch = definitionOf("com.qingqi.quick-launch");
  expect(clipboard).toBeTruthy();
  expect(quickLaunch).toBeTruthy();

  const clipboardMode = windowFullscreenMode(clipboard!.manifest);
  expect(clipboardMode.overFullscreen).toBe(true);
  expect(clipboardMode.workspaces).toBe("all");
  expect(clipboardMode.level).toBe("aboveDock");

  const quickMode = windowFullscreenMode(quickLaunch!.manifest);
  expect(quickMode.overFullscreen).toBe(false);
  expect(quickMode.workspaces).toBe("current");
  expect(quickMode.level).toBe("normal");

  // 通用不变量：只有 overFullscreen 的窗口才申请 all spaces。
  for (const def of DEFINITIONS) {
    const mode = windowFullscreenMode(def.manifest);
    expect(mode.workspaces).toBe(mode.overFullscreen ? "all" : "current");
  }
});

test("Cmd+K 打开命令面板（输入框聚焦时）", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.keyboard.press("mod+k");
  await app.waitUntil(() => app.texts().some((t) => t.includes("全部命令")), { timeout: 3000 });
});

test("Esc 清空搜索词后再次 Esc 关闭启动器", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.type("text:输入命令或搜索", "二维码");
  await app.keyboard.press("escape");
  // 第一次 Esc 清空输入：回到首屏常用命令。
  await app.waitUntil(() => app.texts().some((t) => t.includes("快速启动")), { timeout: 3000 });
  await app.keyboard.press("escape");
  // 第二次 Esc 关闭（隐藏）启动器：headless 下 texts 清空；真机下窗口 visible=false。
  const hidden = () => {
    if (app.texts().length === 0) return true;
    try {
      return app.window("main").state()?.visible === false;
    } catch {
      return false;
    }
  };
  await app.waitUntil(hidden, { timeout: 3000 });
});

test("内联插件顶栏带输入框，输入实时同步给插件", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "qr");
  expect(app.shows("id:launcher-input")).toBe(true);
  // 键盘打开选中的二维码插件（不依赖鼠标命中行，内联优先走键盘模型）。
  await app.keyboard.press("enter");
  await app.waitFor("id:inline-header");
  // 进入内联后顶栏整条换成插件身份：返回、插件名、输入框与独立窗口入口都在这一条里。
  expect(app.shows("id:inline-header")).toBe(true);
  expect(app.shows("id:inline-back")).toBe(true);
  // 顶栏仍是同一个输入框，不再出现「搜索栏 + 画布顶栏」两层 header。
  expect(app.shows("id:launcher-input")).toBe(true);
  // 内联输入框打字：内容实时进入插件并生成二维码。
  await app.type("id:launcher-input", "https://qingqi.example/live");
  await app.waitFor("已生成");
  expect(app.texts().some((text) => text.includes("网址"))).toBe(true);
  // Esc 收起画布，顶栏切回搜索栏。
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.texts().some((text) => text.includes("本机处理")), { timeout: 3000 });
  expect(app.shows("id:launcher-input")).toBe(true);
});

test("内联 ⌥↵ 分离到独立窗口时保留输入", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "qr");
  await app.keyboard.press("enter");
  await app.waitFor("id:inline-header");
  await app.type("id:launcher-input", "https://qingqi.example/detach");
  await app.waitFor("已生成");
  await app.keyboard.press("alt+enter");
  await app.waitUntil(() => app.windowIds().some((id) => id.includes("qr-code")), { timeout: 6000 });
  // 新窗口仍显示同一段内容，而不是空输入。
  await app.waitUntil(() => app.texts().some((text) => text.includes("https://qingqi.example/detach")), {
    timeout: 6000,
  });
});

test("进入内联插件后 Esc 收起画布", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "json");
  await app.keyboard.press("enter");
  await app.waitFor("JSON 源");
  // 焦点此刻在插件内的输入框，全局 keymap 的 Esc 仍应收起内联画布。
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.texts().some((t) => t.includes("JSON 源")), { timeout: 3000 });
});

test("独立窗口 Esc 关闭插件窗口", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.type("text:输入命令或搜索", "剪贴板历史");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.windowIds().some((id) => id.includes("clipboard")), { timeout: 6000 });
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.windowIds().some((id) => id.includes("clipboard")), { timeout: 3000 });
});

test("托盘设置只有网速与高级两组，网速只留四个开关", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.type("text:输入命令或搜索", "托盘");
  await app.keyboard.press("enter");
  await app.waitFor("在菜单栏显示网速");
  const texts = app.texts();
  // 极简四项：展示哪一路、怎么排、要不要箭头。
  for (const label of ["展示", "下载", "上传", "排列", "横向", "垂直", "显示箭头"]) {
    expect(texts.some((text) => text.includes(label))).toBe(true);
  }
  // 花里胡哨的东西都不该在：网卡数量、样式、图标、展示模式。
  for (const gone of ["网卡", "样式", "仅图标", "展示模式", "主速优先", "最大网卡数"]) {
    expect(texts.some((text) => text.includes(gone))).toBe(false);
  }
});

test("首屏不再把最新剪贴板内容塞进列表", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  const before = app.texts();
  // 首屏是命令与应用：不能出现「剪贴板 · xx」这类记录行。
  expect(before.some((text) => text.startsWith("剪贴板 · "))).toBe(false);
});

test("输入 query 后默认选中第一行，回车直接打开", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "json");
  // 输入后默认选中第一行；鼠标没动，选中态不能被 hover 抢走。
  expect(app.viewStyle("id:launcher-row-0")?.backgroundColor).toBeTruthy();
  // 不点鼠标：焦点一直在输入框，回车应由全局键盘模型接管。
  await app.keyboard.press("enter");
  await app.waitFor("JSON 源");
});

test("剪贴板窗口用方向键选行、←→ 切分类", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.type("text:输入命令或搜索", "剪贴板历史");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.windowIds().some((id) => id.includes("clipboard")), { timeout: 6000 });
  // 剪贴板窗口起来后：筛选栏不再有「代码」分类。
  await app.waitUntil(() => app.texts().some((text) => text.includes("已加载")), { timeout: 6000 });
  expect(app.texts().some((text) => text.trim().startsWith("代码"))).toBe(false);
  // ←→ 切分类：状态栏会写出当前分类名。
  const current = (name: string) => () => app.texts().some((text) => text.includes(`当前：${name}`));
  await app.waitUntil(current("全部"), { timeout: 4000 });
  await app.keyboard.press("right");
  await app.waitUntil(current("文本"), { timeout: 4000 });
  await app.keyboard.press("left");
  await app.waitUntil(current("全部"), { timeout: 4000 });
});

test("网速详情弹窗能渲染两行速率与累计流量", async () => {
  const app = await open("../fixtures/net-speed-popup.tsx", { platform: "macos", width: 380, height: 330 });
  await app.waitFor("网络速率");
  // 弹窗里三个信息块：下行 / 上行 / 累计。
  expect(app.texts().some((text) => text.includes("下行"))).toBe(true);
  expect(app.texts().some((text) => text.includes("上行"))).toBe(true);
  expect(app.texts().some((text) => text.includes("本次开机累计接收"))).toBe(true);
});
