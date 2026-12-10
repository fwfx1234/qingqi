// 关于页：设计稿 18 / 图卡 31 的紧凑左对齐版式（500×420）。
// 版本、构建号来自 appInfo() / BUILD_ID / BUILD_DATE，不写死在视图里。
import { Clipboard, Text, View, appInfo, platform, signal } from "nsh";
import { checkForUpdate, runningPackage, shellInfo } from "nsh/updater";
import process, { run } from "process";
import { BUILD_DATE, BUILD_ID } from "../core/version";
import { pluginList } from "../core/registry";
import { TextButton } from "../ui/Controls";

type Row = { label: string; value: string };

/** 读取当前构建与运行时信息，任何一项都可能是未知，用「—」兜底。 */
function buildRows(): Row[] {
  const app = appInfo();
  const rows: Row[] = [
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
function diagnostics(): string {
  return JSON.stringify(
    {
      app: appInfo(),
      platform: { os: platform.os, version: platform.version, idiom: platform.idiom, desktop: platform.desktop },
      dataDir: process.dataDir,
      logFile: process.logFile,
      plugins: pluginList().map((p) => ({ id: p.id, name: p.name })),
      info: buildRows(),
      at: new Date().toISOString(),
    },
    null,
    2
  );
}

export function About() {
  const notice = signal("");
  const checking = signal(false);
  const update = signal("");

  const copyInfo = async () => {
    await Clipboard.writeText(buildRows().map((r) => `${r.label}: ${r.value}`).join("\n"));
    notice.set("已复制版本信息");
  };

  const copyDiagnostics = async () => {
    await Clipboard.writeText(diagnostics());
    notice.set("已复制诊断 JSON");
  };

  const check = async () => {
    checking.set(true);
    update.set("");
    try {
      const found = await checkForUpdate();
      const text = found ? `发现新版本 ${found.version}` : "已是最新版本";
      update.set(text);
      notice.set(text);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      notice.set(`检查更新失败：${message}`);
    } finally {
      checking.set(false);
    }
  };

  const openLink = (url: string, label: string) => {
    run("open", [url]).catch((err) => notice.set(`${label}打不开：${err?.message ?? err}`));
  };

  const version = () => appInfo().version ?? "0.9.2";
  const build = () => `${BUILD_ID}  ·  ${BUILD_DATE}`;

  return (
    <View class="flex-1 flex-col gap-4 bg-background px-6 py-5">
      <View class="gap-1.5">
        <Text class="text-[13px] font-semibold text-foreground">
          {`版本 ${version()} · 构建 ${build()}`}
        </Text>
        <Text class="text-[12px] text-ink-2">技术栈: Rust + GPUI 0.2.2 · SQLite · serde</Text>
        <Text class="text-[12px] text-ink-2">架构: 启动器 + 插件系统 + 平台抽象 + 主题系统</Text>
      </View>

      <View class="border-t border-border" />

      <View class="flex-row items-center gap-4">
        <TextButton label="开源许可" tone="muted" onPress={() => openLink("https://opensource.org/license/mit", "许可页")} />
        <TextButton label="反馈问题" tone="muted" onPress={() => openLink("https://github.com", "反馈页")} />
        <TextButton label="查看文档" tone="muted" onPress={() => openLink("https://www.nsh.run", "文档")} />
        <View class="flex-1" />
        <TextButton label="复制版本信息" tone="muted" onPress={copyInfo} />
        <TextButton label="复制诊断 JSON" tone="muted" onPress={copyDiagnostics} />
      </View>

      <View class="flex-row items-center gap-3">
        <View class="rounded-(--radius-control) bg-primary px-4 py-2" onPress={check}>
          <Text class="text-[12px] font-medium text-primary-foreground">{checking() ? "检查中…" : "检查更新"}</Text>
        </View>
        <Text class="text-[11px] text-ink-3">{update() || "已是最新版本"}</Text>
      </View>

      <View class="flex-1" />
      <Text class="text-[10.5px] text-ink-3" style={{ numberOfLines: 1 }}>
        {notice()}
      </Text>
    </View>
  );
}
