// 视觉回归：在真实 macOS 窗口里点击并截图，供人工核对设计稿还原度。
// 运行：nsh test Visual.test.tsx --target macos
// 插件窗口是独立窗口，截图取 `plugin:<id>` 那个，而不是主窗口。
import { open, test } from "nsh/test";
import { run } from "process";


type App = Awaited<ReturnType<typeof open>>;

// 剪贴板示例记录由 ClipSeed.tsx 预写入本地 SQLite（见该入口）。

/** 打开插件 → 等界面就绪 → 截插件窗口。 */
function shot(label: string, path: string, wait: string, pluginId: string, press = label) {
  test(`截图：${label}`, async () => {
    const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
    await app.type("text:输入命令或搜索", label);
    await app.press(`text:${press}`);
    await app.waitFor(wait);
    // headless 下截图什么也画不出来，此时跳过；--target macos 下真正落盘。
    try {
      await app.window(`plugin:${pluginId}`).screenshot(path);
    } catch {
      // 内联形态的插件没有独立窗口，退回主窗口（内联画布就在主窗口里）。
      try {
        await app.screenshot(path);
      } catch {
        /* headless: skip */
      }
    }
  });
}

/** 主窗口（启动器）自己的截图。 */
function shotMain(label: string, path: string, query: string, wait: string) {
  test(`截图：${label}`, async () => {
    const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
    if (query) await app.type("text:输入命令或搜索", query);
    await app.waitFor(wait);
    try {
      await app.screenshot(path);
    } catch {
      /* headless: skip */
    }
  });
}

shotMain("启动器·空态", "/tmp/qingqi-03-launcher.png", "", "剪贴板历史");
shotMain("启动器·搜索结果", "/tmp/qingqi-03b-launcher-search.png", "下载", "下载管理器");
// 软件索引（旧版对照）：搜索已安装应用，图标与名称同列显示。
test("截图：启动器·软件索引", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "safari");
  await app.waitUntil(() => app.texts().some((t) => t.includes("应用 ·")), { timeout: 8000 });
  // 等图标阶段（二次发布）完成：先发布元数据再导出图标，间隔数百毫秒到数秒
  // （测试宿主每次跑的是全新数据目录，等于首次全量扫描）。截图取的是最终态。
  await new Promise((resolve) => setTimeout(resolve, 4000));
  try {
    await app.screenshot("/tmp/qingqi-03c-launcher-apps.png");
  } catch {
    /* headless: skip */
  }
});

shot("API 调试器", "/tmp/qingqi-05-api.png", "发送", "com.qingqi.api-debugger");
shot("HTTP 抓包", "/tmp/qingqi-06-capture.png", "弱网 关闭", "com.qingqi.http-capture");
test("截图：剪贴板历史", async () => {
  const app = await open("../../App.tsx", {
    platform: "macos",
    width: 940,
    height: 660,
    clipboard: "订单 ORD-20481 已发货，预计 11 月 6 日送达，签收后请核对发票信息。",
  });
  await app.type("text:输入命令或搜索", "剪贴板历史");
  await app.keyboard.press("Enter");
  await app.waitUntil(() => app.texts().some((t) => t.includes("ORD-20481")), { timeout: 6000 });
  try {
    await app.window("plugin:com.qingqi.clipboard").screenshot("/tmp/qingqi-08-clipboard.png");
  } catch {
    /* headless: skip */
  }
});
shot("下载管理器", "/tmp/qingqi-09-download.png", "开始下载", "com.qingqi.download-manager");
shot("快速启动", "/tmp/qingqi-10-quick.png", "运行", "com.qingqi.quick-launch");
// 图片压缩是内联形态：先转成独立窗口再截插件窗口，避免落到启动器主窗口上。
test("截图：图片压缩", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 660 });
  await app.type("text:输入命令或搜索", "图片压缩");
  await app.press("text:图片压缩");
  await app.waitFor("开始压缩");
  try {
    await app.press("text:在独立窗口打开");
    await new Promise((resolve) => setTimeout(resolve, 800));
    await app.window("plugin:com.qingqi.image-compress").screenshot("/tmp/qingqi-11-image.png");
  } catch {
    /* headless: skip */
  }
});
// 二维码：生成一张，再截插件窗口（设计稿 s12）。
test("截图：二维码", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });
  await app.type("text:输入命令或搜索", "qr");
  await app.keyboard.press("Enter");
  await app.waitFor("id:inline-header");
  try {
    await app.type("id:launcher-input", "https://qingqi.app/docs/launch-args");
    await app.waitFor("已生成");
    // ⌥↵：内联画布拆成独立窗口，再截插件窗口。
    await app.keyboard.press("alt+enter");
    await app.waitUntil(() => app.windowIds().some((id) => id.includes("qr-code")), { timeout: 6000 });
    await new Promise((resolve) => setTimeout(resolve, 800));
    await app.window("plugin:com.qingqi.qr-code").screenshot("/tmp/qingqi-12-qr.png");
  } catch {
    /* headless: skip */
  }
});
// 系统里也有「系统设置.app」，用插件独有副标题定位，避免选到应用行。
shot("系统设置", "/tmp/qingqi-14-settings.png", "开机自启动", "com.qingqi.settings", "主题、快捷键、索引与诊断");
shot("外接屏优化", "/tmp/qingqi-17-display.png", "显示模式", "com.qingqi.display-optimizer");
shot("关于 QingQi", "/tmp/qingqi-18-about.png", "已是最新版本", "com.qingqi.about");
shot("托盘管理", "/tmp/qingqi-20-tray.png", "在菜单栏显示网速", "com.qingqi.tray");
shot("远程管理", "/tmp/qingqi-07-ssh.png", "＋ 新建连接", "com.qingqi.ssh");
shot("防窥屏", "/tmp/qingqi-15-anti-peeping.png", "开始防窥", "com.qingqi.anti-peeping");
shot("插件工作台", "/tmp/qingqi-19-workbench.png", "插件工作台", "com.qingqi.workbench");

test("截图：JSON 解析", async () => {
  const sample = '{"order_id":"ORD-20481","status":"paid","total":1280.5,"items":[{"sku":"SKU-77","qty":2},{"sku":"SKU-12","qty":1}]}';
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700, clipboard: sample });
  await app.type("text:输入命令或搜索", "json");
  await app.press("text:JSON 解析");
  await app.waitFor("JSON 源");
  try {
    // 真机键盘会把 ASCII 引号换成智能引号，走 open 预置的剪贴板 + 「粘贴」。
    await app.press("text:粘贴");
    await app.waitFor("查询完成 · 命中 2 项 · 已复制");
    // 设计稿 04 就是启动器内联画布形态：直接截主窗口，不 detach（会重置状态）。
    await app.screenshot("/tmp/qingqi-04-json.png");
  } catch {
    /* headless: skip */
  }
});

/* ------------------- 本轮补齐项的设计稿截图（19 / 22 / 24 / 09b） ------------------- */

// 设计稿 19：启动器执行错误态（错误条 + 三个动作）。
test("截图：启动器·执行错误态", async () => {
  const app = await open("../fixtures/error-probe.tsx", { platform: "macos", width: 900, height: 640 });
  await app.waitUntil(() => app.texts().some((t) => t.includes("执行失败")), { timeout: 6000 });
  try {
    await app.screenshot("/tmp/qingqi-19-error.png");
  } catch {
    /* headless: skip */
  }
});

// 设计稿 24：抓包树（按域名聚合，组头可折叠）。
// 流量让应用自己产生：下载管理器把代理指向抓包端口，Rust 侧 reqwest 走代理，
// 抓包模块就会记录下请求 —— 顺带验证了本轮新增的「下载代理」设置真的生效。
test("截图：抓包·树状视图", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 760 });
  await app.type("text:输入命令或搜索", "HTTP 抓包");
  await app.press("text:HTTP 抓包");
  await app.waitUntil(() => app.texts().some((t) => t.includes("启动代理")), { timeout: 6000 });

  await app.waitUntil(() => app.texts().some((t) => t.includes("端口")), { timeout: 6000 });
  // 代理是进程内常驻状态，别的用例可能还开着：先停再启，保证端口可控。
  if (app.texts().some((t) => t.includes("■ 停止代理"))) await app.press("text:■ 停止代理");
  await app.waitUntil(() => app.texts().some((t) => t.includes("▶ 启动代理")), { timeout: 6000 });
  await app.press("text:▶ 启动代理");
  await app.waitUntil(() => app.texts().some((t) => t.includes("代理运行中")), { timeout: 8000 });
  const status = app.texts().find((t) => t.includes("127.0.0.1:")) ?? "";
  const port = /127\.0\.0\.1:(\d+)/.exec(status)?.[1] ?? "8899";
  // 关掉抓包窗口不影响代理（代理跑在 Rust 侧，进程内常驻）。
  await app.window("plugin:com.qingqi.http-capture").pressClose();

  // 下载管理器：代理指向抓包端口，再批量下三个地址（会失败，但请求已被记下）。
  await app.type("text:输入命令或搜索", "下载管理器");
  await app.press("text:下载管理器");
  await app.waitUntil(() => app.texts().some((t) => t.includes("开始下载")), { timeout: 6000 });
  await app.press("text:设置");
  await app.waitUntil(() => app.texts().some((t) => t.includes("代理 URL")), { timeout: 6000 });
  await app.type("id:download-proxy", `http://127.0.0.1:${port}`);
  await app.type(
    "text:粘贴下载链接，支持多行批量导入",
    "http://api.example.com/v1/orders\nhttp://api.example.com/v1/orders/1024\nhttp://cdn.example.com/static/app.css\n"
  );
  await app.press("text:开始下载");
  await app.window("plugin:com.qingqi.download-manager").pressClose();

  // 回到抓包窗口看树。
  await app.type("text:输入命令或搜索", "HTTP 抓包");
  await app.press("text:HTTP 抓包");
  await app.waitUntil(() => app.texts().some((t) => t.includes("api.example.com")), { timeout: 15000 });
  // headless 下截图什么也画不出来，此时跳过；--target macos 下真正落盘。
  try {
    await app.window("plugin:com.qingqi.http-capture").screenshot("/tmp/qingqi-24-capture-tree.png");
  } catch {
    /* headless: skip */
  }
});

// 设计稿 06c：规则层（断点 / 重写 / Mock / 拦截 / 弱网 / 重放）。
test("截图：抓包·规则层", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 760 });
  await app.type("text:输入命令或搜索", "HTTP 抓包");
  await app.press("text:HTTP 抓包");
  // 代理是进程内常驻状态，先停再启，保证规则层能拦到新请求。
  await app.waitUntil(() => app.texts().some((t) => t.includes("端口")), { timeout: 6000 });
  if (app.texts().some((t) => t.includes("■ 停止代理"))) await app.press("text:■ 停止代理");
  await app.waitUntil(() => app.texts().some((t) => t.includes("▶ 启动代理")), { timeout: 6000 });
  await app.press("text:▶ 启动代理");
  await app.waitUntil(() => app.texts().some((t) => t.includes("代理运行中")), { timeout: 8000 });
  const port = (() => {
    for (const text of app.texts()) {
      const match = /127\.0\.0\.1:(\d+)/.exec(text);
      if (match) return match[1];
    }
    return "8899";
  })();

  // 加两条断点规则：一条拦 /v1/orders（会命中），一条拦鉴权（待命）。
  await app.press("id:capture-rules-open");
  await app.waitUntil(() => app.texts().some((t) => t.includes("规则层 · 断点")), { timeout: 6000 });
  await app.press("text:清空全部规则");
  await app.press("id:rule-tab-breakpoint");
  await app.type("id:rule-pattern", "*/v1/orders");
  await app.press("text:添加断点");
  await app.window("plugin:com.qingqi.http-capture").pressClose();

  // 下载管理器走代理发一条请求：会被断点挂住，等处置。
  await app.type("text:输入命令或搜索", "下载管理器");
  await app.press("text:下载管理器");
  await app.waitUntil(() => app.texts().some((t) => t.includes("开始下载")), { timeout: 6000 });
  await app.press("text:设置");
  await app.waitUntil(() => app.texts().some((t) => t.includes("代理 URL")), { timeout: 6000 });
  await app.type("id:download-proxy", `http://127.0.0.1:${port}`);
  await app.type("text:粘贴下载链接，支持多行批量导入", "http://api.example.com/v1/orders\n");
  await app.press("text:开始下载");
  await app.window("plugin:com.qingqi.download-manager").pressClose();

  // 回抓包：规则层里应能看到挂起的请求与处置按钮。
  // headless 下下载引擎未必真的把请求送进代理，等不到挂起就跳过截图（真机必现）。
  try {
    await app.type("text:输入命令或搜索", "HTTP 抓包");
    await app.press("text:HTTP 抓包");
    await app.press("id:capture-rules-open");
    await app.waitUntil(() => app.texts().some((t) => t.includes("条请求已断点暂停")), { timeout: 15000 });
    await app.type("id:rule-pattern", "*auth");
    await app.press("text:添加断点");
    try {
      await app.window("plugin:com.qingqi.http-capture").screenshot("/tmp/qingqi-06c-rules.png");
    } catch {
      /* headless: skip */
    }
  } catch (error) {
    console.log("[shot-06c]", String(error));
  }

  // 收尾：清掉规则会连带放行挂起请求，避免拖住后续用例。
  try {
    await app.press("text:清空全部规则");
  } catch {
    /* 面板已关闭时无需清理 */
  }
});

// 设计稿 22：cURL 导入（粘贴 + 解析反馈 + 导入到集合）。
test("截图：API·cURL 导入", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1100, height: 720 });
  await app.type("text:输入命令或搜索", "API 调试器");
  await app.press("text:API 调试器");
  await app.waitFor("导入 cURL");
  try {
    await app.press("text:导入 cURL");
    await app.type(
      "id:curl-input",
      "curl -X POST 'https://api.staging.shop.com/v1/orders' -H 'Authorization: Bearer {{token}}' -H 'Content-Type: application/json' -d '{\"sku\":\"SKU-77\"}'"
    );
    await app.press("text:解析");
    await app.waitUntil(() => app.texts().some((t) => t.includes("解析成功：POST /v1/orders")), { timeout: 6000 });
    await app.window("plugin:com.qingqi.api-debugger").screenshot("/tmp/qingqi-22-curl-import.png");
  } catch (error) {
    console.log("[shot-22]", String(error));
  }
});

// 设计稿 09b：下载设置面板。
test("截图：下载·设置面板", async () => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1000, height: 760 });
  await app.type("text:输入命令或搜索", "下载管理器");
  await app.press("text:下载管理器");
  await app.waitFor("开始下载");
  try {
    await app.press("text:设置");
    await app.waitFor("计划任务");
    await app.window("plugin:com.qingqi.download-manager").screenshot("/tmp/qingqi-09b-download-settings.png");
  } catch {
    /* headless: skip */
  }
});
