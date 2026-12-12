// 主窗口的唤起路径：热键、Dock 图标、Finder 重开、退出清理。
//
// 这里的顺序与激活语义很讲究，改动前先读下面 `showLauncher` 的注释。
import { Application, Window } from "nsh/desktop";
import { effect, keymap } from "nsh";
import { Dock } from "qingqi-native";
import { openPluginWindow } from "../../core/runtime";
import { patchPrefs, prefs, prefsReady } from "../../core/prefs";
import { stopBackgroundServices, saveSnapshots } from "../../core/runtime";
import { syncGlobalShortcuts } from "../../core/shortcuts";
import { dispatchAppAction } from "../launcher/model";
import { stopNetSpeedSampler } from "../../core/net-speed";

/** 上一次下发的 Dock 图标状态，避免每次偏好变化都改一次激活策略。 */
let lastDockVisible: boolean | null = null;

/**
 * 唤起主窗口（启动器）。
 *
 * 顺序很关键：必须先 show() 再 Dock.activate()。
 * nsh 的 order_front() 只在 app.isActive() 为假时才补 orderFrontRegardless()；
 * 同步 Dock.activate() 会先把 App 标成已激活，随后 show()/focus() 就跳过这一步，
 * 窗口进不了别人全屏 App 所在的 Space，热键看起来就像没反应。
 * 剪贴板插件是新开窗口，走 first_frame 路径，不受这个分支影响，所以它能正常唤起。
 */
export function showLauncher(): void {
  const win = Window.get("main");
  if (!win) return;
  // 每次唤起前补一次集合行为：nsh 的 workspaces="all" 只给 CanJoinAllSpaces
  // + FullScreenAuxiliary，对重新 show 的窗口不够稳；这里在 Rust 侧补上
  // macOS 13+ 的 CanJoinAllApplications。Rust 侧只处理 workspaces="all" 的
  // 全局入口窗口，普通插件窗口（workspaces="current"）不会被带进全屏 Space。
  Dock.enableFullscreenJoin();
  win.show();
  // focus() 用的 activateIgnoringOtherApps 在 macOS 14+ 已失效；这里用
  // NSRunningApplication.activateWithOptions 抢占前台（对齐旧版 activate_frontmost）。
  Dock.activate();
  win.focus();
}

/** Dock 图标开关：偏好变化时即时切换，值没变就不碰 AppKit。 */
export function installDockIconEffect(): void {
  effect(() => {
    if (!prefsReady()) return;
    const visible = prefs().dockIconVisible;
    if (lastDockVisible === visible) return;
    lastDockVisible = visible;
    Dock.setIconVisible(visible);
  });
}

/** Dock / Finder 点击图标重新唤起宿主：注册一次即可，不随偏好反复解绑重绑。 */
export function installReopenEffect(): void {
  effect(() => {
    const offReopen = Application.on("reopen", showLauncher);
    return () => offReopen();
  });
}

/**
 * 全局快捷键：独立 effect 只读两个键字符串，不与目录 / 托盘的状态一起重跑。
 * 注册与冲突回退都由 core/shortcuts 负责。
 */
export function installHotkeyEffects(): void {
  effect(() => {
    if (!prefsReady()) return;
    syncGlobalShortcuts(prefs().launcherKey, prefs().clipboardKey, showLauncher, () => {
      // 与启动器同理由：全屏 App 占前台时先强制激活，再开窗。
      Dock.activate();
      openPluginWindow("com.qingqi.clipboard");
    });
  });
}

/** 全局键盘模型（设计稿 16）：绑在 app 根，任何焦点/窗口都能触发。 */
export function installAppKeymap(): void {
  effect(() => {
    // 处理逻辑在 Launcher 的 runAction（经 dispatchAppAction 转发），
    // Input.onKeyDown 保留一份兜底，两条路都幂等。
    const off = keymap.bind(
      {
        escape: () => dispatchAppAction("escape"),
        "mod+k": () => dispatchAppAction("palette"),
        "mod+,": () => dispatchAppAction("settings"),
        "mod+r": () => dispatchAppAction("refresh"),
        // 错误态（设计稿 19）：⇧⌘C 复制详情、⌘O 打开日志；无错误时处理器内部直接返回。
        "mod+shift+c": () => dispatchAppAction("copyError"),
        "mod+o": () => dispatchAppAction("openLogs"),
      },
      // when:"always" 关键：默认 notEditing 会让 Escape 在输入框聚焦时失效，
      // 而启动器输入框是 autoFocus 的——正是「Esc 关不掉启动器」的根因。
      { scope: "app", when: "always" }
    );
    return () => off();
  });
}

/**
 * ↑↓/回车只绑主窗口：输入框聚焦时也必须能选行（启动器是键盘优先的工具，
 * 输入框 autoFocus，若按默认 when 让给输入框，↑↓/↵ 就全被吃掉）。
 * 不能用 app scope，否则在剪贴板等插件窗口按回车会误触发启动器条目。
 */
export function installLauncherKeymap(): void {
  effect(() => {
    const off = keymap.bind(
      {
        up: () => dispatchAppAction("up"),
        down: () => dispatchAppAction("down"),
        enter: () => dispatchAppAction("activate"),
        "alt+enter": () => dispatchAppAction("activateWindow"),
      },
      // when:"always" + overFocused：输入框自己绑定的方向键 / 回车也让位给启动器。
      { scope: "window", when: "always", overFocused: true }
    );
    return () => off();
  });
}

/** 退出：显式模式，退出前停采样、停后台服务、落盘窗口快照。 */
export function installQuitEffect(): void {
  effect(() => {
    Application.setQuitMode("explicit");
    const offQuit = Application.on("quit", async () => {
      stopNetSpeedSampler();
      stopBackgroundServices();
      await saveSnapshots();
    });
    return () => offQuit();
  });
}

/** 托盘菜单里的「Dock 图标」项要写偏好，这里集中转发，避免调用方各自 import prefs。 */
export function toggleDockIcon(): void {
  patchPrefs({ dockIconVisible: !prefs().dockIconVisible });
}
