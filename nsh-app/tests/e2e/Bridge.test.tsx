// web 插件 ↔ 宿主 的 RPC 闭环：装一个真实的 `.nshplug`，让页面调用宿主能力，再从宿主侧验证结果。
//
// 为什么要实体包：WebView 里的界面**不进** `app.texts()`，也不能靠 `app.screenshot()` 核对
// （那张图画的是 nsh 自己那层，WKWebView 的内容不在里面）。所以判据放到宿主侧：
// 页面调 `qingqi.app.info()` / `qingqi.fs.write()` / `qingqi.clipboard.writeText()`，
// 全部在宿主进程执行，测试从 `app.clipboard()` 读回结果 —— 通不通一目了然。
//
// 夹具不随仓库提交（2.7 MB，里面是完整 web 运行时），先生成再跑：
//   node scripts/build-plugins.mjs --probe
//   cd nsh-app && nsh test Bridge.test.tsx --target macos
import { exists } from "fs/promises";
import { expect, open, test } from "nsh/test";

/** 探针包路径（`scripts/build-plugins.mjs --probe` 的产物）。 */
const FIXTURE = "/tmp/qingqi-bridge-probe.nshplug";

/** 夹具在不在：不在就没法验证（包里有完整 web 运行时，不随仓库提交）。 */
async function hasFixture(): Promise<boolean> {
  try {
    return await exists(FIXTURE);
  } catch {
    return false;
  }
}

test("web 插件：装包后与宿主完成一次 RPC 往返", async () => {
  if (!(await hasFixture())) {
    console.log(`缺少夹具 ${FIXTURE}：先跑 node scripts/build-plugins.mjs --probe`);
    return;
  }
  const app = await open("../../App.tsx", { platform: "macos", width: 940, height: 700 });

  // 装包：工作台的安装条 + 启动器里立刻可搜到。
  await app.type("text:输入命令或搜索", "workbench");
  await app.press("text:插件工作台");
  await app.waitFor("安装插件包");
  await app.type("id:web-plugin-source", FIXTURE);
  await app.press("id:web-plugin-install");
  await app.waitFor("已安装");
  await app.window("plugin:com.qingqi.workbench").pressClose();

  await app.type("text:输入命令或搜索", "bridge");
  await app.press("text:桥探针");

  // 页面加载 + 三次能力往返，给足渲染时间。
  await new Promise((resolve) => setTimeout(resolve, 5000));

  // headless 引擎不加载 WebView（页面根本不执行，截图也会直接报错）：跳过闭环断言。
  let headless = false;
  try {
    await app.screenshot();
  } catch {
    headless = true;
  }
  if (headless) {
    console.log("headless：WebView 未加载，跳过桥接断言（用 --target macos 运行本测试）");
    return;
  }

  const clip = app.clipboard() ?? "";
  console.log("剪贴板：", clip);
  expect(clip).toContain("bridge-ok");
  // 版本号由宿主的 `Host.info` 给出，证明回包内容真的过了桥。
  expect(clip).toContain("0.9.2");
});
