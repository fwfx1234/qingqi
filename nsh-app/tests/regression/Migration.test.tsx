// 迁移补齐项的回归测试：设计稿 19 / 22 / 24 / 09b / 15 的「本轮新增」逐个断言。
// 这些用例同时也是视觉核对的入口（截图落在 `/tmp/qingqi-*.png`）。
import { expect, open, test } from "nsh/test";
import { Http } from "qingqi-native";
import { reportExecutionFailure, executionFailure, readErrorLog } from "../../src/core/failures";

type App = Awaited<ReturnType<typeof open>>;

/** 启动器里搜到并打开一个插件。 */
async function launch(app: App, label: string) {
  await app.type("text:输入命令或搜索", label);
  await app.press(`text:${label}`);
}

/** 等某段文案出现。 */
async function waitText(app: App, needle: string, timeout = 8000) {
  await app.waitUntil(() => app.texts().some((text) => text.includes(needle)), { timeout });
}

/** 上一个用例可能把代理留在运行态；先停掉再按流程启动。 */
async function ensureStopped(app: App) {
  await app.waitUntil(() => hasText(app, "端口"), { timeout: 5000 });
  if (hasText(app, "■ 停止代理")) await app.press("text:■ 停止代理");
  await app.waitUntil(() => !hasText(app, "■ 停止代理"), { timeout: 5000 });
}

/** 从界面读出代理实际监听端口（端口输入框会保留默认值，别硬编码）。 */
function currentPort(app: App): string {
  for (const text of app.texts()) {
    const match = /127\.0\.0\.1:(\d+)/.exec(text);
    if (match) return match[1];
  }
  return "8899";
}

/**
 * 造一条真的经过本机代理的流量。
 * headless 下 `process.run` 不可用（`process is available on desktop hosts`），
 * 所以改用 Rust 侧 reqwest：同一进程里的抓包代理能直接看到它。
 */
async function throughProxy(proxyPort: string, url: string) {
  const id = `probe-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  return Http.downloadStart(
    id,
    url,
    `/tmp/qingqi-probe-${id}.bin`,
    id,
    JSON.stringify({ proxy: `http://127.0.0.1:${proxyPort}` }),
    () => undefined
  );
}

/** 屏幕上有这段文案吗。 */
function hasText(app: App, needle: string): boolean {
  return app.texts().some((text) => text.includes(needle));
}

test("执行错误态：错误条出现、详情落盘、回车重试", async () => {
  // 渲染探针与 failures 同 bundle：错误条、按键、重试都走真实代码路径。
  const app = await open("../fixtures/error-probe.tsx", { platform: "macos", width: 900, height: 640 });

  await waitText(app, "执行失败");
  expect(hasText(app, "HTTP 抓包 执行失败")).toBe(true);
  expect(hasText(app, "代理端口 8899 已被占用")).toBe(true);
  expect(hasText(app, "详情已写入日志")).toBe(true);
  // 状态栏换成错误态的三个动作。
  expect(hasText(app, "⇧⌘C 复制详情")).toBe(true);
  expect(hasText(app, "⌘O 打开日志")).toBe(true);

  // 日志真的落盘了（⇧⌘C / ⌘O 都依赖它）。
  const log = await readErrorLog();
  expect(log.includes("代理端口 8899 已被占用")).toBe(true);

  // 重试：点「↵ 重试」后错误条消失（探针的重试动作清掉错误态）。
  await app.press("id:error-retry");
  await app.waitUntil(() => !app.texts().some((text) => text.includes("执行失败")), { timeout: 3000 });
});

test("执行错误态：详情真的写进 errors.log", async () => {
  // 纯模块级断言：日志是 ⇧⌘C / ⌘O 的依据，必须落盘。
  const before = await readErrorLog();
  reportExecutionFailure("二维码", new Error("生成失败：内容为空"), () => undefined);
  // 写日志是异步的，等它落地（最多 1 秒）。
  const started = Date.now();
  let log = before;
  while (Date.now() - started < 1000) {
    log = await readErrorLog();
    if (log.includes("生成失败：内容为空")) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect(log.includes("二维码 执行失败")).toBe(true);
  // 信号更新排在写日志之后的下一轮事件循环里。
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(executionFailure()).not.toBe(null);
});

test("cURL 导入：解析 → 预览 → 导入到集合", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 720 });
  await launch(app, "API 调试器");
  await waitText(app, "导入 cURL");

  await app.press("text:导入 cURL");
  await waitText(app, "粘贴 cURL 命令");
  await app.type(
    "id:curl-input",
    "curl -X POST 'https://api.staging.shop.com/v1/orders' -H 'Authorization: Bearer {{token}}' -H 'Content-Type: application/json' -d '{\"sku\":\"SKU-77\"}'"
  );
  await app.press("text:解析");
  await waitText(app, "解析成功：POST /v1/orders");
  expect(hasText(app, "2 个请求头")).toBe(true);
  expect(hasText(app, "1 个变量")).toBe(true);

  await app.press("text:导入到集合");
  await waitText(app, "POST /v1/orders");
  // 查询串拆进参数、鉴权头还原成鉴权面板：结果侧应能看到方法和路径。
  expect(hasText(app, "已导入")).toBe(true);
});

test("抓包树：按域名聚合并可切换列表", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 720 });
  await launch(app, "HTTP 抓包");
  await waitText(app, "启动代理");

  await ensureStopped(app);
  await app.press("text:▶ 启动代理");
  await waitText(app, "代理运行中");
  const port = currentPort(app);

  // 造三条真实流量：同域名两条 + 另一个域名一条（都走本机代理）。
  // 上游在这个环境里连不通也没关系：代理仍会按 Host 记录一条「连接失败」。
  for (const url of [
    "http://example.com/",
    "http://example.com/index.html",
    "http://api.example.com/v1/orders",
  ]) {
    await throughProxy(port, url).catch(() => undefined);
  }

  // 树状视图：域名组头真的出来了（0 个域名 也含「个域名」，必须断言具体域名）。
  await waitText(app, "api.example.com", 10000);
  expect(hasText(app, "example.com")).toBe(true);
  expect(hasText(app, "按域名聚合")).toBe(true);
  await app.press("text:列表");
  await waitText(app, "按抓包顺序");
  await app.press("text:树状");
  await waitText(app, "按域名聚合");
});

test("下载设置：保存目录、计划任务与优先级都写进宿主设置", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1000, height: 720 });
  await launch(app, "下载管理器");
  await waitText(app, "开始下载");
  await app.press("text:设置");
  await waitText(app, "计划任务");

  await app.type("id:download-dir", "~/Downloads/qingqi-test");
  await app.press("text:夜间 22:00 – 06:00");
  await app.press("text:高");
  await waitText(app, "到点自动开始");

  // 保存目录与计划任务进设置后，添加任务会带上它。
  await app.type("text:粘贴下载链接，支持多行批量导入", "https://cdn.example.com/report.csv\n");
  await app.press("text:开始下载");
  await waitText(app, "report.csv");
});

test("防窥屏：自定义图片入口与密码保存", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 900, height: 640 });
  await launch(app, "防窥屏");
  await waitText(app, "防窥密码");
  // 自定义图片行：未选图时提示「深色遮罩」，并提供「选择图片」。
  expect(hasText(app, "自定义图片")).toBe(true);
  expect(hasText(app, "选择图片")).toBe(true);

  await app.type("text:可留空", "2468");
  await app.press("text:开始防窥");
  await waitText(app, "屏幕已进入防窥模式");
});

test("规则层：新增 Mock 规则并真的命中请求", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 720 });
  await launch(app, "HTTP 抓包");
  // 上一个用例可能把代理留在运行态，先统一停掉再按流程启动。
  await ensureStopped(app);
  await waitText(app, "▶ 启动代理");
  await app.press("text:▶ 启动代理");
  await waitText(app, "代理运行中");
  const port = currentPort(app);

  // 打开规则层 → Map Local 页签 → 匹配全部 → 新增。
  await app.press("id:capture-rules-open");
  await waitText(app, "规则层 · 断点");
  // 规则存在 Rust 静态状态里，跨用例会残留；先清空保证匹配唯一。
  await app.press("text:清空全部规则");
  await waitText(app, "已清空全部规则");
  await app.press("id:rule-tab-mock");
  await app.type("id:rule-pattern", "*");
  await app.press("text:添加 Mock");
  await waitText(app, "待命中");

  // 造一条流量：规则命中后直接回包，请求不会再真正出网。
  await throughProxy(port, "http://mock.example.com/v1/ping").catch(() => undefined);

  // 命中次数从「待命中」变成「已命中 1 次」，说明 Rust 侧规则确实生效。
  await app.waitUntil(() => hasText(app, "已命中 1 次"), { timeout: 8000 });

  // 收尾：清掉规则，避免影响后续用例。
  await app.press("text:清空全部规则");
  await waitText(app, "已清空全部规则");
});

test("规则层：断点命中后挂起，点放行才继续", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 720 });
  await launch(app, "HTTP 抓包");
  // 上一个用例可能把代理留在运行态，先统一停掉再按流程启动。
  await ensureStopped(app);
  await waitText(app, "▶ 启动代理");
  await app.press("text:▶ 启动代理");
  await waitText(app, "代理运行中");
  const port = currentPort(app);

  await app.press("id:capture-rules-open");
  await waitText(app, "规则层 · 断点");
  await app.press("text:清空全部规则");
  await waitText(app, "已清空全部规则");
  await app.press("id:rule-tab-breakpoint");
  await app.type("id:rule-pattern", "*");
  await app.press("text:添加断点");
  await waitText(app, "待命中");
  // 关掉面板再发请求，让工具栏能显示挂起计数。
  await app.press("text:关闭");

  const request = throughProxy(port, "http://hold.example.com/v1/slow").catch(() => undefined);

  // 挂起：工具栏出现「1 条请求已断点暂停」。
  await app.waitUntil(() => hasText(app, "条请求已断点暂停"), { timeout: 10000 });
  await app.press("id:capture-held");
  await waitText(app, "规则层 · 断点");
  await waitText(app, "hold.example.com");
  await app.press("text:放行");
  await waitText(app, "已放行该请求");

  await request;
  // 放行后请求落回正常路径（这里上游不可达，记一条连接失败）。
  await app.waitUntil(() => !hasText(app, "条请求已断点暂停"), { timeout: 8000 });

  // 收尾：清掉规则，避免影响后续用例。
  await app.press("text:清空全部规则");
  await waitText(app, "已清空全部规则");
});
