// 系统能力检测：剪贴板 / 通知 / 文件 / 进程四项权限，应用索引与 Storage 计数。
//
// 初始化与「开发诊断 · 重新检测」共用同一份 recheck，避免两处逻辑漂移。
import { Clipboard, Notifications, Storage, effect, signal } from "nsh";
import * as fsp from "fs/promises";
import { homedir } from "os";
import { run } from "process";
import { paths } from "../../core/paths";

/** 系统检测模型：在 `useSettings` 里调用一次。 */
export function useSystemChecks() {
  const clipboardCheck = signal("checking");
  const notifyCheck = signal("checking");
  const fileCheck = signal("checking");
  const execCheck = signal("checking");
  const apps = signal<{ count: number; at: number }>({ count: 0, at: 0 });
  const storageKeys = signal(0);

  /** 扫描 /Applications 与 ~/Applications，只统计 .app 文件名。 */
  const scanApps = () => {
    const dirs = ["/Applications", `${homedir()}/Applications`];
    Promise.all(dirs.map((dir) => fsp.readdir(dir).catch(() => [] as string[]))).then(([a, b]) => {
      const names = [...a, ...b].filter((name) => /\.app$/i.test(name));
      apps.set({ count: new Set(names.map((name) => name.replace(/\.app$/i, ""))).size, at: Date.now() });
    });
  };

  /** 四项检测：初始化与「开发诊断 · 重新检测」走同一条路径。 */
  const recheck = () => {
    clipboardCheck.set("checking");
    notifyCheck.set("checking");
    fileCheck.set("checking");
    execCheck.set("checking");
    Clipboard.hasText().then(
      () => clipboardCheck.set("ok"),
      () => clipboardCheck.set("fail")
    );
    Notifications.permission().then(
      (value) => notifyCheck.set(value),
      () => notifyCheck.set("unavailable")
    );
    fsp.exists(paths.root).then(
      (value) => fileCheck.set(value ? "ok" : "fail"),
      () => fileCheck.set("fail")
    );
    run("/usr/bin/true").then(
      () => execCheck.set("ok"),
      () => execCheck.set("fail")
    );
  };

  // 首次挂载检测一次；检测结果与索引统计都是本页自用的只读快照。
  effect(() => {
    recheck();
    Storage.keys().then(
      (keys) => storageKeys.set(keys.length),
      () => {}
    );
    scanApps();
  });

  return { clipboardCheck, notifyCheck, fileCheck, execCheck, apps, storageKeys, recheck, scanApps };
}

/** 系统检测模型类型。 */
export type SystemChecksModel = ReturnType<typeof useSystemChecks>;
