// 关于页的状态：复制反馈、检查更新与打开外链。
import { Clipboard, signal } from "nsh";
import { checkForUpdate } from "nsh/updater";
import { run } from "process";
import { buildRows, diagnostics } from "./info";

/** 关于页模型：在 `About` 渲染期调用一次。 */
export function useAbout() {
  const notice = signal("");
  const checking = signal(false);
  const update = signal("");

  const copyInfo = async () => {
    await Clipboard.writeText(buildRows().map((row) => `${row.label}: ${row.value}`).join("\n"));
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
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      notice.set(`检查更新失败：${message}`);
    } finally {
      checking.set(false);
    }
  };

  const openLink = (url: string, label: string) => {
    run("open", [url]).catch((error) => notice.set(`${label}打不开：${error?.message ?? error}`));
  };

  return { notice, checking, update, copyInfo, copyDiagnostics, check, openLink };
}
