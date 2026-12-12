// 系统设置模型：导航、偏好读写、目录与诊断动作。
// 系统能力检测 / 应用索引在 use-system-checks；视图只组合侧栏 / 分类与状态栏。
import { Clipboard, colorScheme, effect, signal } from "nsh";
import { Application } from "nsh/desktop";
import * as fsp from "fs/promises";
import { homedir } from "os";
import { run } from "process";
import { pluginList } from "../../core/registry";
import { paths } from "../../core/paths";
import { APP_VERSION } from "../../core/version";
import { DEFAULT_PREFS, isPluginEnabled, patchPrefs, prefs } from "../../core/prefs";
import { useSystemChecks } from "./use-system-checks";
import type { SettingsModel } from "./types";

/** `~` 开头的路径展开成用户目录；open 只接受真实路径。 */
function expand(path: string): string {
  return path.startsWith("~") ? `${homedir()}${path.slice(1)}` : path;
}

/**
 * 设置页模型：在 `SystemSettings` 渲染期调用一次。
 * @param initialCategory 默认选中的分类，由 sections 元数据传入，避免两处各写一份。
 */
export function useSettings(initialCategory: string): SettingsModel {
  const category = signal(initialCategory);
  const query = signal("");
  const notice = signal("");
  const autoStart = signal(prefs().autoStart);
  const checks = useSystemChecks();

  effect(() => {
    Application.launchAtLogin().then(
      (value) => {
        autoStart.set(value);
        patchPrefs({ autoStart: value });
      },
      () => autoStart.set(prefs().autoStart)
    );
  });

  const setAutoStart = async (next: boolean) => {
    try {
      await Application.setLaunchAtLogin(next);
      const actual = await Application.launchAtLogin();
      autoStart.set(actual);
      patchPrefs({ autoStart: actual });
      notice.set(actual ? "已加入登录项" : "已移出登录项");
    } catch {
      notice.set("当前构建无法修改登录项（开发运行时不支持）");
      autoStart.set(prefs().autoStart);
    }
  };

  const testShortcut = (value: string): boolean =>
    /^(mod|cmd|meta|super|win|ctrl|control|alt|shift)(\+(mod|cmd|meta|super|win|ctrl|control|alt|shift))*\+[a-z0-9,\-\/=.\[\];'` ]+$/.test(
      value.trim().toLowerCase()
    );

  const updateShortcut = (which: "launcherKey" | "clipboardKey", value: string) => {
    const normalized = value.trim().toLowerCase();
    if (!testShortcut(normalized)) {
      notice.set("快捷键格式应为 alt+space、mod+shift+k 这样");
      return;
    }
    patchPrefs(which === "launcherKey" ? { launcherKey: normalized } : { clipboardKey: normalized });
    notice.set("快捷键已保存，立即生效");
  };

  const resetShortcuts = () => {
    patchPrefs({ launcherKey: DEFAULT_PREFS.launcherKey, clipboardKey: DEFAULT_PREFS.clipboardKey });
    notice.set("快捷键已恢复默认");
  };

  const openPath = (path: string) => {
    if (!path) {
      notice.set("当前环境没有这个目录");
      return;
    }
    run("open", [expand(path)]).catch(() => notice.set("无法打开目录"));
  };

  const enabledCount = () => pluginList().filter((p) => isPluginEnabled(p.id)).length;

  /** 把当前偏好写成数据目录下的 qingqi-config.json，方便迁移与排查。 */
  const exportConfig = async () => {
    const dir = paths.root;
    try {
      await fsp.mkdir(dir, { recursive: true });
      await fsp.writeFile(`${dir}/qingqi-config.json`, JSON.stringify(prefs(), null, 2));
      notice.set("已导出 qingqi-config.json");
    } catch (error) {
      notice.set(`导出失败：${String(error)}`);
    }
  };

  const copyDataDir = async () => {
    await Clipboard.writeText(paths.root);
    notice.set("已复制数据目录");
  };

  /** 诊断报告只放只读快照，复制给维护者即可定位环境问题。 */
  const copyDiagnostics = async () => {
    const report = {
      at: new Date().toISOString(),
      version: APP_VERSION,
      appearance: colorScheme(),
      prefs: prefs(),
      plugins: { total: pluginList().length, enabled: enabledCount() },
      checks: {
        clipboard: checks.clipboardCheck(),
        notifications: checks.notifyCheck(),
        files: checks.fileCheck(),
        process: checks.execCheck(),
      },
    };
    await Clipboard.writeText(JSON.stringify(report, null, 2));
    notice.set("诊断信息已复制");
  };

  return {
    category,
    query,
    notice,
    autoStart,
    ...checks,
    setAutoStart,
    updateShortcut,
    resetShortcuts,
    openPath,
    enabledCount,
    pluginList,
    exportConfig,
    copyDataDir,
    copyDiagnostics,
  };
}
