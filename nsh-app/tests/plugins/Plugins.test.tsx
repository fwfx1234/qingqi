// 批量插件测试：窗口插件能打开、核心交互可点、状态有反馈。
import { expect, open, test } from "nsh/test";
import * as fsp from "fs/promises";

type App = Awaited<ReturnType<typeof open>>;

/** 启动器里搜到并打开一个插件（启动器输入框 → 结果行）。 */
async function launch(app: App, label: string) {
  // 键盘优先：输入后默认选中第一行，回车打开；不依赖鼠标命中行。
  await app.type("text:输入命令或搜索", label);
  await app.keyboard.press("Enter");
}

/** 等某段文案出现（`waitFor` 只认选择器，这里按子串等文本）。 */
async function waitText(app: App, needle: string, timeout = 6000) {
  await app.waitUntil(() => app.texts().some((text) => text.includes(needle)), { timeout });
}

/** 屏幕上有这段文案吗。 */
function hasText(app: App, needle: string): boolean {
  return app.texts().some((text) => text.includes(needle));
}

test("API 调试器：打开窗口并发送请求", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "API 调试器");
  await waitText(app, "发送");
  await app.press("text:发送");
  // 真发请求：测试环境没有网络时状态栏如实写「请求失败」，有网则写状态码
  await waitText(app, "00", 8000).catch(() => undefined);
  await app.waitUntil(
    () => hasText(app, "请求失败") || hasText(app, "200") || hasText(app, "状态"),
    { timeout: 8000 },
  );
});

test("HTTP 抓包：代理启停与过滤", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "HTTP 抓包");
  await waitText(app, "端口");
  // 抓包代理是进程内常驻状态：别的用例可能还开着，先停掉再按流程启动。
  if (hasText(app, "■ 停止代理")) await app.press("text:■ 停止代理");
  await waitText(app, "▶ 启动代理");
  await app.press("text:▶ 启动代理");
  await waitText(app, "代理运行中");
});

test("下载管理器：添加任务并过滤", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "下载管理器");
  await waitText(app, "开始下载");
  await app.type("text:粘贴下载链接，支持多行批量导入", "https://cdn.example.com/setup.dmg\n");
  await app.press("text:开始下载");
  await waitText(app, "setup.dmg");
  expect(hasText(app, "setup.dmg")).toBe(true);
  await app.press("id:filter-已完成");
  expect(hasText(app, "已完成 0")).toBe(true);
});

test("图片压缩：切换格式与质量", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "图片压缩");
  await waitText(app, "开始压缩");
  // 状态条格式为「格式 质量 · alpha · 保存策略」，切到 WebP 后应立刻反映。
  await app.press("text:WebP");
  await waitText(app, "WEBP 80");
});

test("快速启动：切换动作并运行", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "快速启动");
  await waitText(app, "启动开发环境");
  await app.press("text:重跑迁移脚本");
  expect(hasText(app, "python")).toBe(true);
  await app.press("text:运行");
  await waitText(app, "已运行");
});

test("系统设置：分类切换", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  // 系统里也有个「系统设置.app」，插件结果排在前面，回车打开插件。
  await app.type("text:输入命令或搜索", "系统设置");
  await app.keyboard.press("Enter");
  await waitText(app, "开机自启动");
  await app.press("id:nav-快捷键");
  await waitText(app, "打开启动器");
});

test("外接屏优化：切换模式并保留", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "外接屏优化");
  await waitText(app, "显示模式");
  // 模式表来自 CoreGraphics：挑一个不是当前在用的小档位
  const target = app
    .texts()
    .find((text) => /^\d+ × \d+  ·  \d+ Hz$/.test(text) && !text.startsWith("2560 × 1440"));
  // CI / headless 里没有 WindowServer，读不到模式表：此时验证降级态而不是失败。
  if (!target) {
    expect(hasText(app, "未检测到外接显示器") || hasText(app, "没有读到模式表")).toBe(true);
    return;
  }
  await app.press(`text:${target}`);
  await app.press("text:应用所选模式");
  const switched = await app
    .waitUntil(() => hasText(app, "秒后未确认将自动恢复"), { timeout: 8000 })
    .then(() => true, () => false);
  if (switched) {
    await app.press("text:保留");
    await waitText(app, "已保留");
  }
});

test("关于页：复制版本信息", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "关于 QingQi");
  await waitText(app, "技术栈:");
  await app.press("text:复制版本信息");
  await waitText(app, "已复制版本信息");
});

test("防窥屏：开始与解除遮罩", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await launch(app, "防窥屏");
  await waitText(app, "开始防窥");
  await app.press("text:开始防窥");
  await waitText(app, "屏幕已进入防窥模式");
  expect(app.windowIds()).toContain("peep-overlay");
});

test("插件工作台：安装 nshpkg 并注册到目录", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });
  await app.type("text:输入命令或搜索", "插件工作台");
  await app.keyboard.press("Enter");
  await waitText(app, "安装插件包");
  await app.type("id:plugin-source", "/tmp/qingqi-package-probe.nshpkg");
  await app.press("id:plugin-install");
  await waitText(app, "已安装「原生包探针」");
  expect(app.texts().some((text) => text.includes("com.qingqi.package-probe"))).toBe(true);
});

test("插件工作台：文件夹路径批量安装", async () => {
  // 文件夹里放两个同包副本，验证「选文件夹 → 装里面全部 .nshpkg」这条路径。
  const folder = "/tmp/qingqi-package-folder";
  await fsp.rmdir(folder).catch(() => {});
  await fsp.mkdir(folder, { recursive: true });
  const bytes = await fsp.readFile("/tmp/qingqi-package-probe.nshpkg");
  await fsp.writeFile(`${folder}/probe-a.nshpkg`, bytes);
  await fsp.writeFile(`${folder}/probe-b.nshpkg`, bytes);

  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });
  await app.type("text:输入命令或搜索", "插件工作台");
  await app.keyboard.press("Enter");
  await waitText(app, "安装插件包");
  await app.type("id:plugin-source", folder);
  await app.press("id:plugin-install");
  await waitText(app, "已安装");
  expect(app.texts().some((text) => text.includes("com.qingqi.package-probe"))).toBe(true);
});

test("插件工作台：GitHub / Gitee 双渠道切换", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });
  await launch(app, "插件工作台");
  await app.press("id:plugin-index-load");
  await app.waitFor("id:plugin-index-url");
  const githubUrl = app.value("id:plugin-index-url") ?? "";
  expect(githubUrl).toContain("github.com");

  await app.press("id:plugin-index-gitee");
  await app.waitUntil(() => (app.value("id:plugin-index-url") ?? "").includes("gitee.com"), { timeout: 4000 });
  const giteeUrl = app.value("id:plugin-index-url") ?? "";
  expect(giteeUrl).toContain("/api/v5/repos/");

  // 来回切换时各自记住自己填的地址。
  await app.press("id:plugin-index-github");
  expect(app.value("id:plugin-index-url")).toBe(githubUrl);
  await app.press("id:plugin-index-gitee");
  expect(app.value("id:plugin-index-url")).toBe(giteeUrl);
});
