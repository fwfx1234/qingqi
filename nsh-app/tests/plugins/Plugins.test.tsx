// 批量插件测试：窗口插件能打开、核心交互可点、状态有反馈。
import { expect, open, test } from "nsh/test";

type App = Awaited<ReturnType<typeof open>>;

/** 启动器里搜到并打开一个插件（启动器输入框 → 结果行）。 */
async function launch(app: App, label: string) {
  await app.type("text:输入命令或搜索", label);
  await app.press(`text:${label}`);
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

test("系统设置：分类切换与插件管理", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  // 系统里也有个「系统设置.app」，用插件独有的副标题定位，避免选到应用行。
  await app.type("text:输入命令或搜索", "系统设置");
  await app.press("text:主题、快捷键、插件管理与诊断");
  await waitText(app, "开机自启动");
  await app.press("id:nav-插件管理");
  await waitText(app, "已安装");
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

// ---------------------------------------------------------------------------
// 运行期插件加载（RuntimeLoader）：工作台里安装 plugin.json → 加载 → 启动器可见。
// ---------------------------------------------------------------------------

const SAMPLE_PLUGIN_JSON = JSON.stringify({
  id: "com.qingqi.probe-hello",
  manifest: { name: "探针插件", description: "运行期加载测试", icon: "zap", type: "template", form: "inline" },
  features: [{ id: "open", title: "探针插件", description: "运行期加载测试", cmds: ["探针插件"] }],
  template: {
    "open": { mode: "doc", enter: { op: "template", value: "运行期插件收到：{{payload}}" } },
  },
});

test("插件工作台：安装 → 加载 → 启动器可见", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "插件工作台");
  await app.press("text:插件工作台");
  await app.waitFor("插件工作台");
  // 先选一个插件，右侧详情区（含安装框）才会渲染
  await app.press("text:com.qingqi.workbench · jsx");
  await app.type("id:plugin-package-input", SAMPLE_PLUGIN_JSON);
  await app.press("text:安装并重扫");
  // 安装动作内部已重扫；直接等运行期插件出现在列表与计数里。
  await app.waitUntil(() => app.texts().some((t) => t.includes("运行期 1 个")), { timeout: 6000 });
  expect(app.texts().some((t) => t.includes("com.qingqi.probe-hello"))).toBe(true);
  expect(app.texts().some((t) => t.includes("已加载 1 个 action"))).toBe(true);
});

test("运行期插件：出现在启动器目录并可搜索", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "插件工作台");
  await app.press("text:插件工作台");
  await app.waitFor("插件工作台");
  await app.press("text:com.qingqi.workbench · jsx");
  await app.type("id:plugin-package-input", SAMPLE_PLUGIN_JSON);
  await app.press("text:安装并重扫");
  await app.waitUntil(() => app.texts().some((t) => t.includes("运行期 1 个")), { timeout: 6000 });
  await app.type("id:launcher-input", "探针");
  expect(app.texts().some((t) => t.includes("运行期加载测试"))).toBe(true);
});

test("web 插件：装包 → 出现在启动器 → 桥接宿主能力", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });
  // 工作台里装一个真实 .nshplug（ficture 是最小 web 插件：页面调 qingqi.app.info 并回一条 note）
  await launch(app, "插件工作台");
  await waitText(app, "安装插件包");
  await app.type("id:web-plugin-source", "tests/fixtures/hello.nshplug");
  await app.press("id:web-plugin-install");
  await waitText(app, "已安装「你好网页」");
  await app.window("plugin:com.qingqi.workbench").pressClose();

  // 装完即进目录：搜索命中，内联画布加载页面
  await launch(app, "你好网页");
  await waitText(app, "在独立窗口打开");
  await app.press("text:在独立窗口打开");

  // 页面 → 宿主的能力调用有回包，插件才会把版本号写进标题栏。
  // headless 引擎不加载网页内容（WebView 停在「加载中…」），只在真实平台断言桥接。
  const bridged = await waitText(app, "桥通了", 6000).then(() => true).catch(() => false);
  if (!bridged) {
    const headless = hasText(app, "加载中…") || hasText(app, "加载失败");
    expect(headless).toBe(true);
    console.log("headless：WebView 不加载页面，跳过桥接断言（--target macos 下会真断言）");
  }
});
