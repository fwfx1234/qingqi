// 全局偏好：一处读取、一处保存，所有窗口共享。
// 旧 key（qingqi.settings.v1 / qingqi.prefs.v1）首次启动自动接管，避免升级丢设置。
import { Storage, signal } from "nsh";
import { bus } from "./bus";
import { hostHooks } from "./host";

export interface Prefs {
  autoStart: boolean;
  themeMode: "system" | "light" | "dark";
  launcherKey: string;
  clipboardKey: string;
  closeBehavior: "最小化到托盘" | "退出应用" | "保持运行";
  disabledPlugins: string[];
  trayEnabled: boolean;
  traySpeed: boolean;
  /** 菜单栏显示下行速率。 */
  traySpeedDown: boolean;
  /** 菜单栏显示上行速率。 */
  traySpeedUp: boolean;
  /** 两路怎么排：`horizontal` 一行，`vertical` 上下两行。 */
  traySpeedLayout: "horizontal" | "vertical";
  /** 速率前是否带 ↓ / ↑ 箭头。 */
  traySpeedArrow: boolean;
  /** 菜单栏里网速项与主托盘图标的左右顺序：`iconFirst` 图标在左，`speedFirst` 网速在左。 */
  traySpeedOrder: "iconFirst" | "speedFirst";
  /** 是否在 macOS Dock 里展示应用图标；关闭后仍可从菜单栏图标 / 热键唤起。 */
  dockIconVisible: boolean;
  trayRefreshMs: number;
  windowIdleSecs: number;
  keepPluginWindows: boolean;
  proxyAutoConfig: boolean;
  proxyPort: number;
  downloadDir: string;
  downloadConcurrency: number;
  downloadSpeedLimit: number;
  /** 计划任务：立即开始 / 夜间 22:00–06:00 到点自动开始（设计稿 s09b）。 */
  downloadSchedule: "立即开始" | "夜间 22:00 – 06:00";
  /** 新任务默认优先级（设计稿 s09b「补 A1」）。 */
  downloadPriority: "高" | "普通" | "低";
  /** 下载代理 URL；空串直连，支持 http / https / socks5。 */
  downloadProxy: string;
  /** 全局请求头，一条一行 `Key: Value`。 */
  downloadHeaders: string;
  imageOutput: string;
  antiPeepPassword: string;
  /** 防窥遮罩的自定义图片绝对路径；空串表示用深色遮罩（设计稿 15）。 */
  antiPeepImage: string;
  /** 安装和打开 nshpkg 时验证可信签名，默认关闭。 */
  verifyPluginSignatures: boolean;
  devDiagnostics: boolean;
  apiEnv: { name: string; vars: { key: string; value: string }[] };
  /** 剪贴板设置（设计稿 08b）：采集类型、长度上限、过滤规则。 */
  clipboardCaptureText: boolean;
  clipboardCaptureImage: boolean;
  clipboardCaptureFiles: boolean;
  clipboardMaxLen: 4096 | 20480 | 102400;
  clipboardFilterRules: string[];
}

export const DEFAULT_PREFS: Prefs = {
  autoStart: false,
  themeMode: "system",
  launcherKey: "alt+space",
  clipboardKey: "alt+v",
  closeBehavior: "最小化到托盘",
  disabledPlugins: [],
  trayEnabled: true,
  traySpeed: true,
  traySpeedDown: true,
  traySpeedUp: true,
  traySpeedLayout: "vertical",
  traySpeedArrow: true,
  traySpeedOrder: "iconFirst",
  dockIconVisible: true,
  trayRefreshMs: 1000,
  windowIdleSecs: 300,
  keepPluginWindows: true,
  proxyAutoConfig: false,
  proxyPort: 8899,
  downloadDir: "~/Downloads/qingqi",
  downloadConcurrency: 3,
  downloadSpeedLimit: 0,
  downloadSchedule: "立即开始",
  downloadPriority: "普通",
  downloadProxy: "",
  downloadHeaders: "",
  imageOutput: "~/Desktop/compressed",
  antiPeepPassword: "",
  antiPeepImage: "",
  verifyPluginSignatures: false,
  devDiagnostics: false,
  apiEnv: {
    name: "staging",
    vars: [
      { key: "base_url", value: "https://api.staging.shop.com/v1" },
      { key: "token", value: "" },
      { key: "page", value: "1" },
    ],
  },
  clipboardCaptureText: true,
  clipboardCaptureImage: true,
  clipboardCaptureFiles: false,
  clipboardMaxLen: 20480,
  clipboardFilterRules: ["password", "token=", "身份证号", "银行卡号"],
};

const KEY = "qingqi.prefs.v2";
const LEGACY_KEYS = ["qingqi.prefs.v1", "qingqi.settings.v1"];

export const prefs = signal<Prefs>(DEFAULT_PREFS);
export const prefsReady = signal(false);
const listeners = new Set<(next: Record<string, unknown>) => void>();

function normalize(raw: Partial<Prefs> | null | undefined): Prefs {
  const merged: Prefs = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== "object") return merged;
  for (const key of Object.keys(raw) as (keyof Prefs)[]) {
    const value = raw[key];
    if (value !== undefined && value !== null) {
      (merged as unknown as Record<string, unknown>)[key] = value;
    }
  }
  merged.disabledPlugins = Array.isArray(raw.disabledPlugins)
    ? raw.disabledPlugins.filter((item): item is string => typeof item === "string")
    : [];
  merged.verifyPluginSignatures = raw.verifyPluginSignatures === true;
  merged.apiEnv = raw.apiEnv && typeof raw.apiEnv === "object" ? raw.apiEnv : DEFAULT_PREFS.apiEnv;
  // 网速：排列只认两个值；上下两路至少留一路，否则菜单栏会出现一个空项。
  merged.traySpeedLayout = raw.traySpeedLayout === "horizontal" ? "horizontal" : "vertical";
  merged.traySpeedOrder = raw.traySpeedOrder === "speedFirst" ? "speedFirst" : "iconFirst";
  if (typeof raw.dockIconVisible === "boolean") merged.dockIconVisible = raw.dockIconVisible;
  if (!merged.traySpeedDown && !merged.traySpeedUp) merged.traySpeedDown = true;
  return merged;
}

export async function loadPrefs(): Promise<void> {
  try {
    const raw = await Storage.getItem(KEY);
    if (raw) {
      prefs.set(normalize(JSON.parse(raw) as Partial<Prefs>));
    } else {
      for (const legacy of LEGACY_KEYS) {
        const value = await Storage.getItem(legacy);
        if (!value) continue;
        const parsed = JSON.parse(value) as Record<string, unknown>;
        prefs.set(
          normalize({
            autoStart: typeof parsed.autoStart === "boolean" ? parsed.autoStart : undefined,
            themeMode: parsed.themeMode === "浅色" ? "light" : parsed.themeMode === "深色" ? "dark" : undefined,
            launcherKey: typeof parsed.launcherKey === "string" ? parsed.launcherKey : undefined,
            clipboardKey: typeof parsed.clipboardKey === "string" ? parsed.clipboardKey : undefined,
            disabledPlugins: Array.isArray(parsed.disabledPlugins) ? (parsed.disabledPlugins as string[]) : undefined,
            apiEnv: parsed.apiEnv as Prefs["apiEnv"],
          })
        );
        break;
      }
    }
  } catch {
    // 损坏的配置回退到默认值，不让应用启动失败。
  }
  prefsReady.set(true);
}

export function patchPrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...prefs(), ...patch };
  prefs.set(next);
  Storage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  for (const listener of listeners) {
    try {
      listener(next as unknown as Record<string, unknown>);
    } catch {
      // 订阅者异常不影响保存。
    }
  }
  bus.emit("settings.changed", patch);
  return next;
}

export function isPluginEnabled(id: string): boolean {
  return !prefs().disabledPlugins.includes(id);
}

export function setPluginEnabled(id: string, enabled: boolean): void {
  const set = new Set(prefs().disabledPlugins);
  if (enabled) set.delete(id);
  else set.add(id);
  patchPrefs({ disabledPlugins: [...set] });
}

export function formatShortcut(shortcut: string): string {
  return shortcut
    .split("+")
    .map((key) => {
      const lower = key.toLowerCase();
      if (lower === "alt") return "Option";
      if (lower === "mod" || lower === "meta" || lower === "cmd") return "⌘";
      if (lower === "shift") return "Shift";
      if (lower === "control" || lower === "ctrl") return "Ctrl";
      if (lower === "space") return "Space";
      return key.length === 1 ? key.toUpperCase() : key;
    })
    .join(" + ");
}

/** 把设置能力接进宿主 API：宿主自己与插件走同一条路径。 */
export function installSettingsHooks(): void {
  hostHooks.getSetting = <T = unknown,>(key: string) => (prefs() as unknown as Record<string, unknown>)[key] as T;
  hostHooks.setSetting = (key, value) => {
    patchPrefs({ [key]: value } as Partial<Prefs>);
  };
  hostHooks.allSettings = () => prefs() as unknown as Record<string, unknown>;
  hostHooks.watchSettings = (cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };
}
