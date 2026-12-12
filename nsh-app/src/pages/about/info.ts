// 关于页的数据收集：构建信息、运行时信息与诊断 JSON。
//
// 全部是纯读取，不持有 signal；可在测试或别处直接调用。
import { appInfo, platform } from "nsh";
import { runningPackage, shellInfo } from "nsh/updater";
import process from "process";
import { pluginList } from "../../core/registry";

export type InfoRow = { label: string; value: string };

/** 读取当前构建与运行时信息，任何一项都可能是未知，用「—」兜底。 */
export function buildRows(): InfoRow[] {
  const app = appInfo();
  const rows: InfoRow[] = [
    { label: "应用名称", value: app.name ?? "—" },
    { label: "版本", value: app.version ?? "—" },
    { label: "构建号", value: app.build === null ? "—" : String(app.build) },
    { label: "应用标识", value: app.id ?? "—" },
    { label: "构建类型", value: app.development ? "开发构建（nsh run / test）" : "发布构建" },
  ];
  try {
    const shell = shellInfo();
    rows.push({ label: "NSH 运行时", value: shell.nshVersion });
    rows.push({
      label: "安装包版本",
      value: shell.version ? `${shell.version}（${shell.build ?? "—"}）` : "未以安装包运行",
    });
    rows.push({ label: "签名分包", value: shell.packages ? "支持" : "不支持" });
  } catch {
    rows.push({ label: "NSH 运行时", value: "不可用" });
  }
  try {
    const pkg = runningPackage();
    rows.push({ label: "运行中的包", value: pkg ? `${pkg.version}  ·  ${pkg.build}` : "代码目录直跑" });
  } catch {
    rows.push({ label: "运行中的包", value: "—" });
  }
  rows.push({ label: "系统", value: `${platform.os} ${platform.version}` });
  rows.push({ label: "形态", value: platform.idiom });
  rows.push({ label: "数据目录", value: process.dataDir ?? "（宿主未提供）" });
  rows.push({ label: "日志文件", value: process.logFile ?? "（写入系统控制台）" });
  return rows;
}

/** 诊断信息：复制版本信息时附带插件清单，便于排查动态插件问题。 */
export function diagnostics(): string {
  return JSON.stringify(
    {
      app: appInfo(),
      platform: { os: platform.os, version: platform.version, idiom: platform.idiom, desktop: platform.desktop },
      dataDir: process.dataDir,
      logFile: process.logFile,
      plugins: pluginList().map((plugin) => ({ id: plugin.id, name: plugin.name })),
      info: buildRows(),
      at: new Date().toISOString(),
    },
    null,
    2
  );
}
