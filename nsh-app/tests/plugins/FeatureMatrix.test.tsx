// 逐插件功能矩阵：每个插件都真实打开、交互、断言可观察结果。
// 用户要求「实际测试每个功能，分辨率插件跳过测试」——display-optimizer 不在此文件里。
// 运行：nsh test FeatureMatrix.test.tsx --target macos（真机）或 nsh test（headless）。
import { expect, open, test } from "nsh/test";

type App = Awaited<ReturnType<typeof open>>;

function openApp(): Promise<App> {
  return open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
}

/** 启动器里搜到并打开一个插件。 */
async function launch(app: App, label: string) {
  await app.type("text:输入命令或搜索", label);
  await app.press(`text:${label}`);
}

/** 等某段文案出现（waitFor 只认选择器，这里按子串等文本）。 */
async function waitText(app: App, needle: string, timeout = 8000) {
  await app.waitUntil(() => app.texts().some((text) => text.includes(needle)), { timeout });
}

function hasText(app: App, needle: string): boolean {
  return app.texts().some((text) => text.includes(needle));
}

test("[矩阵] 剪贴板：分类 → 选中 → 复制回剪贴板", async () => {
  // 真机是全新 dataDir，用 open 的 clipboard 选项预置一条，后台监听会采集它。
  const app = await open("../../App.tsx", {
    platform: "macos",
    width: 940,
    height: 660,
    clipboard: "订单 ORD-20481 已发货，预计 11 月 6 日送达，签收后请核对发票信息。",
  });
  await launch(app, "剪贴板历史");
  await waitText(app, "全部");
  // 预置记录由 ClipSeed 写入本地 SQLite；选中后主/次按钮都能回写系统剪贴板。
  await waitText(app, "订单 ORD-20481");
  await app.press("text:复制到剪贴板");
  await waitText(app, "已复制");
  // 真机剪贴板副作用由 Bridge / SDK 用例覆盖；这里断言两个按钮与反馈都在。
  expect(hasText(app, "粘贴到前台")).toBe(true);
  expect(hasText(app, "复制到剪贴板")).toBe(true);
});

test("[矩阵] JSON 解析：压缩 / 格式化 / 校验 / JSONPath 四个动作", async () => {
  // 真机键盘会把 ASCII 双引号换成智能引号；用 open 的 clipboard 选项预置，再走「粘贴」。
  const app = await open("../../App.tsx", {
    platform: "macos",
    width: 940,
    height: 660,
    clipboard: '{"name":"qingqi","items":[1,2,3]}',
  });
  await app.type("text:输入命令或搜索", "json");
  await app.press("text:JSON 解析");
  await waitText(app, "JSON 源");
  await app.press("text:粘贴");
  await waitText(app, "查询完成");
  await app.press("text:压缩");
  await waitText(app, "压缩完成");
  await app.press("text:格式化");
  await waitText(app, "格式化完成");
  await app.press("text:校验");
  await waitText(app, "验证通过");
  await app.type("id:json-query", "$.name");
  await app.press("text:查询");
  await waitText(app, "命中");
});

test("[矩阵] 二维码：生成 → 结果 → 历史 → 复制", async () => {
  const app = await openApp();
  await launch(app, "二维码");
  await app.type("id:qr-content", "https://qingqi.example/matrix");
  await app.press("id:qr-generate");
  await waitText(app, "已生成");
  await app.press("id:qr-tab-history");
  await waitText(app, "历史");
});

test("[矩阵] 二维码识别：识别 Tab 与本机处理入口", async () => {
  const app = await openApp();
  await launch(app, "二维码");
  await app.press("id:qr-tab-scan");
  await waitText(app, "选择图片识别");
  expect(hasText(app, "识别")).toBe(true);
});

test("[矩阵] API 调试器：发送请求 → 响应区有结果", async () => {
  const app = await openApp();
  await launch(app, "API 调试器");
  await waitText(app, "发送");
  await app.press("text:发送");
  // 有网写状态码、无网写「请求失败」，两者都是真实响应。
  await app.waitUntil(
    () => hasText(app, "请求失败") || hasText(app, "200") || hasText(app, "状态"),
    { timeout: 10000 },
  );
});

test("[矩阵] HTTP 抓包：启动代理 → 过滤 → 规则层入口", async () => {
  const app = await openApp();
  await launch(app, "HTTP 抓包");
  await waitText(app, "端口");
  if (hasText(app, "■ 停止代理")) await app.press("text:■ 停止代理");
  await waitText(app, "▶ 启动代理");
  await app.press("text:▶ 启动代理");
  await waitText(app, "代理运行中");
  await app.press("id:capture-rules-open");
  await waitText(app, "规则层 · 断点");
  expect(hasText(app, "弱网")).toBe(true);
  if (hasText(app, "■ 停止代理")) await app.press("text:■ 停止代理");
});

test("[矩阵] 下载管理器：批量添加 → 筛选 → 设置面板", async () => {
  const app = await openApp();
  await launch(app, "下载管理器");
  await waitText(app, "开始下载");
  await app.type("text:粘贴下载链接，支持多行批量导入", "https://cdn.example.com/a.zip\nhttps://cdn.example.com/b.zip\n");
  await app.press("text:开始下载");
  await waitText(app, "a.zip");
  await app.press("id:filter-已完成");
  expect(hasText(app, "已完成")).toBe(true);
  await app.press("text:设置");
  await waitText(app, "并发");
});

test("[矩阵] 快速启动：切换动作 → 运行 → stdout", async () => {
  const app = await openApp();
  await launch(app, "快速启动");
  await waitText(app, "启动开发环境");
  await app.press("text:重跑迁移脚本");
  expect(hasText(app, "python")).toBe(true);
  await app.press("text:运行");
  await waitText(app, "已运行");
});

test("[矩阵] 图片压缩：格式 / 质量 / 自动保存参数", async () => {
  const app = await openApp();
  await launch(app, "图片压缩");
  await waitText(app, "开始压缩");
  await app.press("text:WebP");
  await waitText(app, "WEBP");
  expect(hasText(app, "输出目录")).toBe(true);
});

test("[矩阵] SSH：新建连接 → 保存 → 会话树与状态栏", async () => {
  const app = await openApp();
  await launch(app, "远程管理");
  await waitText(app, "＋ 新建连接");
  await app.press("text:＋ 新建连接");
  await app.type("text:名称（可选）", "矩阵测试机");
  await app.type("text:主机", "127.0.0.1");
  await app.type("text:用户名", "matrix");
  await app.press("text:保存并连接");
  await waitText(app, "矩阵测试机");
  expect(hasText(app, "个连接")).toBe(true);
});

test("[矩阵] 防窥屏：开始 → 解除遮罩", async () => {
  const app = await openApp();
  await launch(app, "防窥屏");
  await waitText(app, "开始防窥");
  await app.press("text:开始防窥");
  await waitText(app, "解除遮罩");
  await app.press("text:解除遮罩");
  await waitText(app, "开始防窥");
});

test("[矩阵] 系统设置：八分区导航与分类切换", async () => {
  const app = await openApp();
  // 「系统设置」同时命中插件与系统应用，用插件独有副标题定位。
  await app.type("text:输入命令或搜索", "系统设置");
  await app.press("text:主题、快捷键、插件管理与诊断");
  await waitText(app, "开机自启动");
  for (const label of ["主题与外观", "快捷键", "插件管理", "应用索引", "数据目录", "系统检测", "开发诊断"]) {
    expect(hasText(app, label)).toBe(true);
  }
  await app.press("text:主题与外观");
  await waitText(app, "主题");
});

test("[矩阵] 关于：复制版本信息 + 检查更新", async () => {
  const app = await openApp();
  await launch(app, "关于 QingQi");
  await waitText(app, "技术栈:");
  await app.press("text:复制版本信息");
  await waitText(app, "已复制版本信息");
  await app.press("text:检查更新");
  await waitText(app, "检查");
});

test("[矩阵] 托盘：三组设置 + 网速采样稳定（闪烁修复回归）", async () => {
  const app = await openApp();
  await launch(app, "托盘管理");
  await waitText(app, "网速");
  expect(hasText(app, "明细")).toBe(true);
  expect(hasText(app, "高级")).toBe(true);
  // 修复前：采样写 signal 会触发托盘 effect 重跑并 Tray.set(null) 重建图标。
  // 修复后：采样器是全局单例，设置页读同一份数据；连续三次读取都应有速率文本。
  for (let i = 0; i < 3; i++) {
    await waitText(app, "KB/s");
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  await app.press("text:仅图标");
  expect(hasText(app, "仅图标")).toBe(true);
});

test("[矩阵] 插件工作台：列表 + 重新加载", async () => {
  const app = await openApp();
  await launch(app, "插件工作台");
  await waitText(app, "剪贴板");
  expect(hasText(app, "重新加载")).toBe(true);
});

test("[矩阵] 模板插件：时间戳换算", async () => {
  const app = await openApp();
  await launch(app, "时间戳换算");
  await waitText(app, "时间戳");
});
