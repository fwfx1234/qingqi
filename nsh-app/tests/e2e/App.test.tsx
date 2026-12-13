// 端到端测试：启动器 → 内联画布 / 独立窗口 → 插件交互。
import { expect, open, test } from "nsh/test";

test("启动器列出常用命令并能搜到其余", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  // 首屏只排前 9 条（设计稿 03 的等高行），其余靠搜索
  expect(app.texts()).toContain("快速启动");
  await app.type("text:输入命令或搜索", "二维码");
  await app.waitFor("二维码");
});

test("搜索后回车进入 JSON 内联画布", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "json");
  await app.keyboard.press("Enter");
  await app.waitFor("JSON 源");
  expect(app.texts()).toContain("内联");
});

test("JSON 格式化输出", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "json");
  await app.keyboard.press("Enter");
  await app.type("id:json-source", '{"a":1}');
  await app.press("text:格式化");
  await app.waitFor("格式化完成");
});

test("二维码生成", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "qr");
  await app.keyboard.press("Enter");
  // 简化后不再有「生成」按钮：启动器输入框打字，插件实时生成。
  await app.type("id:launcher-input", "https://example.com");
  await app.waitFor("已生成");
  expect(app.texts().some((text) => text.includes("网址"))).toBe(true);
});

test("模板插件：时间戳换算", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "ts");
  await app.keyboard.press("Enter");
  await app.waitFor("输入秒 / 毫秒时间戳，或 2026-12-07 12:00 这样的日期");
  // 进入内联后启动器输入框仍在：正文实时传给模板插件。
  await app.type("id:launcher-input", "1700000000");
  await app.waitFor("毫秒级时间戳");
});

test("剪贴板窗口：空态与分类计数", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.waitFor("剪贴板历史");
  await app.type("text:输入命令或搜索", "剪贴板");
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().some((t) => t.includes("已加载")), { timeout: 6000 });
  expect(app.windowIds().some((id) => id.includes("clipboard"))).toBe(true);
  expect(app.texts().some((t) => /^全部 \d+$/.test(t))).toBe(true);
});
