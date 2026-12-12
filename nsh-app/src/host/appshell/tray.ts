// 托盘图标 + 菜单栏网速项。
//
// 两条独立的 AppKit 路径：`Tray` 是状态栏图标 + 菜单，`MenuBar` 是单独的网速文字项。
// 速率每秒在变，绝不能进「重建菜单」的 effect —— 那会让 NSMenu 每秒重建一次。
import { effect, signal } from "nsh";
import { Tray } from "nsh/desktop";
import { MenuBar } from "qingqi-native";
import { openPluginWindow } from "../../core/runtime";
import { patchPrefs, prefs, prefsReady, type Prefs } from "../../core/prefs";
import { ensureNetSpeedSampler, netSpeed } from "../../core/net-speed";
import { showLauncher, toggleDockIcon } from "./launcher-window";
import { toggleNetSpeedPopup } from "./net-speed-popup";

/** 插件通过 `contributeTray` 贡献的菜单项；结构变化就重建菜单。 */
export const trayItems = signal<{ id: string; label: string; onSelect: () => void }[]>([]);

/**
 * 托盘图标：白色放大镜，和菜单栏里其它图标一样是单色实心线。
 * nsh 把 SVG 当模板图，最终按菜单栏文字色绘制；这里写白色是给不走模板的
 * 平台留的兜底（深色菜单栏下同样是白的）。
 */
const TRAY_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="10.4" cy="10.4" r="6.3" fill="none" stroke="#FFFFFF" stroke-width="2.2"/><path d="M15.3 15.3L20.3 20.3" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/></svg>'
  );

/** 菜单栏网速项上一次下发的文字（`""` = 未显示）；相同就不再重画。 */
let menuBarText = "";
/** 最近算出的两行速率；重建状态栏项时直接复用，避免额外读采样状态。 */
let cachedSpeedLines: [string, string] = ["", ""];
/** 上一次状态栏项的结构（托盘开关 / 网速开关 / 左右顺序）；变化才移除重建。 */
let statusBarKey = "";

/**
 * 菜单栏里的速率：数字固定 3 位 + 一个空格 + 单位，箭头由调用方拼接。
 * 数字位数恒定 → 整行字符数恒定 → 文字宽度恒定，速率上下浮动时状态栏项
 * 不会抖动；宽度稳定性靠「固定字符数」实现，Rust 侧用自适应长度紧贴文字，
 * 不再另设一个过宽的定宽模板，避免与其他图标之间留出大片空白。
 * @param bytesPerSec 速率（字节/秒）。
 * @returns 形如 `"9.8 KB/s"` / `" 12 KB/s"` / `"888 MB/s"` 的定长文本。
 */
export function menuBarRate(bytesPerSec: number): string {
  const mb = bytesPerSec / 1024 / 1024;
  const value = mb >= 1 ? mb : bytesPerSec / 1024;
  const unit = mb >= 1 ? "MB/s" : "KB/s";
  // 小于 9.95 保留一位小数（"9.8" 本身 3 格）；更大的取整后补到 3 格。
  const text = value < 9.95 ? value.toFixed(1) : String(Math.round(value)).padStart(3, " ");
  return `${text} ${unit}`;
}

/**
 * 把采样值排成菜单栏文字：横向一行、垂直两行，箭头可关。
 * @param current 当前偏好。
 * @param rx 下行速率（字节/秒）。
 * @param tx 上行速率（字节/秒）。
 * @returns `[上, 下]` 两行文字；横排时第二行为空串。
 */
export function trayRateLines(current: Prefs, rx: number, tx: number): [string, string] {
  const mark = current.traySpeedArrow ? ["↓ ", "↑ "] : ["", ""];
  const down = `${mark[0]}${menuBarRate(rx)}`;
  const up = `${mark[1]}${menuBarRate(tx)}`;
  if (current.traySpeedDown && current.traySpeedUp) {
    return current.traySpeedLayout === "vertical" ? [down, up] : [`${down} ${up}`, ""];
  }
  return [current.traySpeedDown ? down : up, ""];
}

/**
 * 菜单栏是否要显示网速项。
 * @param current 当前偏好。
 * @returns 需要显示时返回 true。
 */
export function speedShown(current: Prefs): boolean {
  return current.trayEnabled && current.traySpeed && (current.traySpeedDown || current.traySpeedUp);
}

/**
 * 状态栏结构指纹：只有这三项变化才需要移除并重建两个状态栏项。
 * 纯速率变化只更新文字，绝不重建菜单。
 * @param current 当前偏好。
 * @returns 结构指纹字符串。
 */
export function statusKeyOf(current: Prefs): string {
  return `${current.trayEnabled}|${speedShown(current)}|${current.traySpeedOrder}`;
}

/**
 * 托盘与网速项的三个 effect（必须在组件渲染期调用，才能进当前响应式作用域）：
 * ① 结构变化才重建菜单；② 每秒只改网速文字；③ 20ms 轮询菜单栏点击。
 */
export function installTrayEffects(): void {
  // 托盘图标 + 菜单 + 网速项的顺序：结构不变就只更新已有项。
  // 网速每秒都在变，绝不能进这个 effect —— 那会让 Tray.set 每秒重建一次
  // NSMenu（每个菜单项一个 JS 闭包 + 一份 AppKit 对象），状态栏内存一路涨。
  // macOS 的状态栏项按创建顺序从左到右排；要换左右顺序，必须先移除再按新顺序重建。
  effect(() => {
    const current = prefs();
    if (!prefsReady()) return;
    const contributed = trayItems();
    const show = speedShown(current);
    const key = statusKeyOf(current);
    if (key !== statusBarKey) {
      // 只有结构变化才移除两项；单纯速率变化走下面的文字更新路径。
      MenuBar.set("", "", false);
      Tray.set(null);
      statusBarKey = key;
    }
    const applySpeed = () => {
      if (show) MenuBar.set(cachedSpeedLines[0], cachedSpeedLines[1], true);
      else MenuBar.set("", "", false);
    };
    const applyTray = () => {
      if (!current.trayEnabled) {
        Tray.set(null);
        return;
      }
      Tray.set({
        icon: TRAY_ICON,
        tooltip: "QingQi · 启动器",
        menu: [
          { label: "打开启动器", shortcut: current.launcherKey, onSelect: showLauncher },
          { label: "剪贴板历史", shortcut: current.clipboardKey, onSelect: () => openPluginWindow("com.qingqi.clipboard") },
          { type: "separator" },
          {
            label: "在 Dock 显示图标",
            checked: current.dockIconVisible,
            onSelect: toggleDockIcon,
          },
          {
            label: "菜单栏显示网速",
            checked: current.traySpeed,
            onSelect: () => patchPrefs({ traySpeed: !prefs().traySpeed }),
          },
          {
            label: "网速详情…",
            onSelect: toggleNetSpeedPopup,
          },
          { type: "separator" },
          ...contributed.map((item) => ({ label: item.label, onSelect: item.onSelect })),
          { label: "插件管理", onSelect: () => openPluginWindow("com.qingqi.workbench") },
          { label: "关于QingQi", onSelect: () => openPluginWindow("com.qingqi.about") },
          { type: "separator" },
          { label: "退出QingQi", role: "quit" },
        ],
      });
    };
    // 先创建的项排左边：顺序偏好在这里落地。
    if (show && current.traySpeedOrder === "speedFirst") {
      applySpeed();
      applyTray();
    } else {
      applyTray();
      applySpeed();
    }
  });

  // 网速：独立的菜单栏文字项（Rust 侧 NSStatusItem），与上面的图标分开。
  // 这里每秒只更新这一个项的标题，不碰 Tray、不重建菜单。
  // 文字没变就不下发：空闲时速率长期是同一串字，没必要每秒重画一次
  // 富文本（每次都会 new 一个 NSAttributedString），省掉无谓的分配。
  effect(() => {
    const current = prefs();
    if (!prefsReady()) return;
    ensureNetSpeedSampler(current.trayRefreshMs);
    const { rx, tx } = netSpeed();
    const show = speedShown(current);
    const lines = trayRateLines(current, rx, tx);
    cachedSpeedLines = lines;
    const next = show ? `${lines[0]}\u0000${lines[1]}` : "";
    if (next !== menuBarText) {
      menuBarText = next;
      MenuBar.set(lines[0], lines[1], show);
    }
  });

  // 菜单栏点击单独高频轮询：不能挂在上面的网速 effect 里——那个最快也要等
  // trayRefreshMs（默认 1s）下一次采样才跑一次，点一下最多延迟 1 秒。
  // takeClick 只是读一个原子标志，20ms 轮询几乎无开销，点击即时响应。
  effect(() => {
    if (!prefsReady()) return;
    const poll = setInterval(() => {
      if (speedShown(prefs()) && MenuBar.takeClick()) toggleNetSpeedPopup();
    }, 20);
    return () => clearInterval(poll);
  });
}
