// 应用入口：基座启动流程 —— 偏好、宿主 API、目录、热键、托盘、工作区恢复。
// 主窗口只承载启动器；插件在启动器内联画布或独立窗口里渲染。
import { View, effect, keymap, mount, setColorScheme, signal } from "nsh";
import { Application, Tray, Window, displays } from "nsh/desktop";
import { Dock, MenuBar } from "qingqi-native";
import { ensureNetSpeedSampler, netSpeed, stopNetSpeedSampler } from "./src/core/net-speed";
import { NetSpeedPopup } from "./src/host/NetSpeedPopup";
import { Launcher, dispatchAppAction } from "./src/host/Launcher";
import { DEFINITIONS, allDefinitions, definitionOf } from "./src/core/registry";
import { loadPlugins, loaderVersion } from "./src/core/loader";
import { refreshWebPlugins, webPackages } from "./src/core/webplugins";
import {
  installRuntimeHooks,
  openPluginWindow,
  restoreSnapshots,
  saveSnapshots,
  stopBackgroundServices,
  syncBackgroundServices,
} from "./src/core/runtime";
import { installHostHooks } from "./src/core/host";
import {
  installSettingsHooks,
  isPluginEnabled,
  loadPrefs,
  patchPrefs,
  prefs,
  prefsReady,
  type Prefs,
} from "./src/core/prefs";
import { loadFrecency, rebuildCatalog } from "./src/core/catalog";
import { syncGlobalShortcuts } from "./src/core/shortcuts";

const trayItems = signal<{ id: string; label: string; onSelect: () => void }[]>([]);
let booted = false;

/** 托盘图标：白色放大镜，和菜单栏里其它图标一样是单色实心线。
 *  nsh 把 SVG 当模板图，最终按菜单栏文字色绘制；这里写白色是给不走模板的
 *  平台留的兜底（深色菜单栏下同样是白的）。 */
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
/** 上一次下发的 Dock 图标状态，避免每次偏好变化都改一次激活策略。 */
let lastDockVisible: boolean | null = null;

/**
 * 菜单栏里的速率：数字固定 3 位 + 一个空格 + 单位，箭头由调用方拼接。
 * 数字位数恒定 → 整行字符数恒定 → 文字宽度恒定，速率上下浮动时状态栏项
 * 不会抖动；宽度稳定性靠「固定字符数」实现，Rust 侧用自适应长度紧贴文字，
 * 不再另设一个过宽的定宽模板，避免与其他图标之间留出大片空白。
 * @param bytesPerSec 速率（字节/秒）。
 * @returns 形如 `"9.8 KB/s"` / `" 12 KB/s"` / `"888 MB/s"` 的定长文本。
 */
function menuBarRate(bytesPerSec: number): string {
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
function trayRateLines(current: Prefs, rx: number, tx: number): [string, string] {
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
function speedShown(current: Prefs): boolean {
  return current.trayEnabled && current.traySpeed && (current.traySpeedDown || current.traySpeedUp);
}

/**
 * 状态栏结构指纹：只有这三项变化才需要移除并重建两个状态栏项。
 * 纯速率变化只更新文字，绝不重建菜单。
 * @param current 当前偏好。
 * @returns 结构指纹字符串。
 */
function statusKeyOf(current: Prefs): string {
  return `${current.trayEnabled}|${speedShown(current)}|${current.traySpeedOrder}`;
}

/** 网速详情弹窗的宽度（点）：够放两行大字与曲线，又不至于挡住半个屏幕。 */
const NET_SPEED_POPUP_WIDTH = 380;

/** 打开 / 收起网速详情弹窗（贴在菜单栏速率项下方）。 */
function toggleNetSpeedPopup(): void {
  const opened = Window.get("net-speed");
  if (opened) {
    opened.close();
    return;
  }
  const width = NET_SPEED_POPUP_WIDTH;
  const height = 330;
  let x: number | undefined;
  let y: number | undefined;
  try {
    const raw = MenuBar.bounds();
    if (raw) {
      const at = JSON.parse(raw) as { x: number; y: number; width: number; height: number };
      x = Math.round(at.x + at.width / 2 - width / 2);
      y = Math.round(at.y + at.height + 6);
    }
  } catch {
    // 拿不到菜单位置就让系统居中，弹窗内容不受影响。
  }
  if (x !== undefined && y !== undefined) {
    // 贴右边缘时把弹窗推回屏幕内，别让一半落在屏幕外。
    const display = displays().find((item) => item.bounds.origin.y === 0) ?? displays()[0];
    if (display) {
      const maxX = display.bounds.origin.x + display.bounds.size.width - width - 8;
      x = Math.max(display.bounds.origin.x + 8, Math.min(x, maxX));
    }
  }
  const popup = Window.open(() => <NetSpeedPopup />, {
    id: "net-speed",
    title: "网络速率",
    kind: "popup",
    // 对齐启动器：保留系统 frame 才有原生圆角。frame="none" 时窗口本身是矩形，
    // 只有内容 View 画圆角，圆角外会露出一圈直角背景 —— 就是截图里的尖角。
    frame: "default",
    titleBar: { style: "hidden", height: 0, controlsOffset: { x: -1000, y: -1000 } },
    transparent: true,
    // popover 材质自带一层不透明底，会把原生圆角外的四角填成直角；
    // 和启动器一样用 window 材质，圆角由系统裁切。
    backdrop: "window",
    shadow: true,
    level: "aboveDock",
    workspaces: "all",
    activate: true,
    focusable: true,
    resizable: false,
    closable: true,
    closeOnBlur: true,
    closeOnEscape: true,
    defaultSize: { width, height },
    ...(x !== undefined && y !== undefined ? { defaultPosition: { x, y } } : {}),
  });
  // 菜单栏 NSStatusItem 点击默认不激活 app，弹窗不会成为 key window，
  // closeOnBlur / focusChange 都依赖「曾经拿到 key」才会在失焦时触发 —— 于是点别处不关闭。
  // 打开后强制激活 App 并 focus 窗口，让它真正拿到键盘焦点，失焦关闭才生效。
  Dock.activate();
  popup.focus();
  popup.on("focusChange", ({ focused }) => {
    if (!focused) popup.close();
  });
}

function boot() {
  if (booted) return;
  booted = true;
  installHostHooks({
    registerFeatures: (pluginId, features) => {
      const def = definitionOf(pluginId) ?? DEFINITIONS.find((item) => item.id === pluginId);
      if (def) {
        def.contributes = def.contributes ?? {};
        def.contributes.features = [...(def.contributes.features ?? []), ...features];
      }
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      return () => rebuildCatalog(allDefinitions(), isPluginEnabled);
    },
    descriptors: () => {
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      return [];
    },
    contributeTray: (id, item) => {
      trayItems.update((list) => [...list.filter((entry) => entry.id !== id), { id, ...item }]);
      return () => trayItems.update((list) => list.filter((entry) => entry.id !== id));
    },
    log: (line) => console.log(`[qingqi] ${line}`),
  });
  installSettingsHooks();
  installRuntimeHooks();
  loadFrecency();
  // 后台服务与窗口无关：启动器还没显示、剪贴板窗口没打开时也要开始采集。
  syncBackgroundServices(allDefinitions());
  void loadPlugins().then(() => {
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    syncBackgroundServices(allDefinitions());
  });
  // 运行期安装的 web 插件：起本地静态服务 + 扫描安装目录，装好即出现在启动器里。
  void refreshWebPlugins().then(() => rebuildCatalog(allDefinitions(), isPluginEnabled));
  // 装 / 卸插件只动 loader 版本号，目录跟着重算，不重编译宿主。
  effect(() => {
    loaderVersion();
    rebuildCatalog(allDefinitions(), isPluginEnabled);
  });
  rebuildCatalog(allDefinitions(), isPluginEnabled);
  void restoreSnapshots();
}

function showLauncher() {
  const win = Window.get("main");
  if (!win) return;
  // 先主动激活应用再 show/focus：nsh 的 focus() 用的是 macOS 14+ 已失效的
  // activateIgnoringOtherApps，全屏 App 占着前台时抢不过来。这里用
  // NSRunningApplication.activateWithOptions 抢占前台（对齐 GPUI 版 activate_frontmost）。
  // 窗口跨 Space 显示由 Window 的 workspaces="all" 负责，无需额外设置。
  Dock.activate();
  win.show();
  win.focus();
}

function App() {
  effect(() => {
    void loadPrefs().then(() => boot());
  });

  // 运行期插件变化（安装/卸载/重载）：重建命令目录，动态插件立刻可被搜索。
  effect(() => {
    loaderVersion();
    if (!prefsReady()) return;
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    // 运行期新装的后台插件立即生效，已卸载 / 禁用的立即清理。
    syncBackgroundServices(allDefinitions());
  });

  // 主题单独一个 effect：改刷新间隔、Dock 开关等无关偏好时不重建目录。
  effect(() => {
    if (!prefsReady()) return;
    setColorScheme(prefs().themeMode);
  });

  // 插件目录 / 后台服务只在启用集合变化时重算（托盘、网速偏好不在此列）。
  effect(() => {
    if (!prefsReady()) return;
    prefs().disabledPlugins;
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    syncBackgroundServices(allDefinitions());
  });

  // Dock 图标：偏好变化时即时切换，值没变就不碰 AppKit。
  effect(() => {
    if (!prefsReady()) return;
    const visible = prefs().dockIconVisible;
    if (lastDockVisible === visible) return;
    lastDockVisible = visible;
    Dock.setIconVisible(visible);
  });

  // Dock / Finder 点击图标重新唤起宿主：注册一次即可，不随偏好反复解绑重绑。
  effect(() => {
    const offReopen = Application.on("reopen", showLauncher);
    return () => offReopen();
  });

  // 全局快捷键：独立 effect 只读两个键字符串，不与目录 / 托盘的状态一起重跑。
  effect(() => {
    if (!prefsReady()) return;
    syncGlobalShortcuts(
      prefs().launcherKey,
      prefs().clipboardKey,
      showLauncher,
      () => {
        // 与启动器同理由：全屏 App 占前台时先强制激活，再开窗。
        Dock.activate();
        openPluginWindow("com.qingqi.clipboard");
      }
    );
  });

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
        tooltip: "青柒 · 启动器",
        menu: [
          { label: "打开启动器", shortcut: current.launcherKey, onSelect: showLauncher },
          { label: "剪贴板历史", shortcut: current.clipboardKey, onSelect: () => openPluginWindow("com.qingqi.clipboard") },
          { type: "separator" },
          {
            label: "在 Dock 显示图标",
            checked: current.dockIconVisible,
            onSelect: () => patchPrefs({ dockIconVisible: !prefs().dockIconVisible }),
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
          { label: "插件管理", onSelect: () => openPluginWindow("com.qingqi.settings") },
          { label: "关于青柒", onSelect: () => openPluginWindow("com.qingqi.about") },
          { type: "separator" },
          { label: "退出青柒", role: "quit" },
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

  effect(() => {
    Application.setQuitMode("explicit");
    const offQuit = Application.on("quit", async () => {
      stopNetSpeedSampler();
      stopBackgroundServices();
      await saveSnapshots();
    });
    return () => offQuit();
  });

  // 全局键盘模型（设计稿 16）：绑在 app 根，任何焦点/窗口都能触发。
  // 处理逻辑在 Launcher 的 runAction（经 dispatchAppAction 转发），
  // Input.onKeyDown 保留一份兜底，两条路都幂等。
  effect(() => {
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

  // ↑↓/回车只绑主窗口：输入框聚焦时也必须能选行（启动器是键盘优先的工具，
  // 输入框 autoFocus，若按默认 when 让给输入框，↑↓/↵ 就全被吃掉）。
  // 不能用 app scope，否则在剪贴板等插件窗口按回车会误触发启动器条目。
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

  // 启动器是一整块毛玻璃卡片。模糊完全由系统材质提供（<Window backdrop="window"> →
  // macOS NSVisualEffectView / UnderWindowBackground），它按窗口背后的真实壁纸实时计算，
  // 对齐 gpui 版 vibrancy.rs。这里只叠一层半透明底色让明暗主题都能读清文字。
  // 刻意不画任何渐变光晕：设计稿 03 的淡绿是模糊了绿色壁纸的结果，画死就成了假玻璃。
  return (
    <View
      class="flex-1 flex-col overflow-hidden bg-background/55"
      // 显式挂系统毛玻璃材质：对齐 gpui 版 vibrancy.rs 的
      // NSVisualEffectView(underWindowBackground / behindWindow / active)。
      // 只设窗口 backdrop 在部分 macOS 版本上不会真正模糊，视图级这层是保底。
      macos={{ backdrop: { material: "underWindowBackground", blending: "behindWindow", state: "active" } }}
    >
      <Launcher />
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="青柒"
    // 保留系统 frame 才能拿到原生圆角 + 原生毛玻璃材质；标题栏隐藏、
    // 交通灯移到屏幕外，启动器就成了设计稿 03 那种无边框玻璃卡片。
    frame="default"
    titleBar={{ style: "hidden", height: 0, controlsOffset: { x: -1000, y: -1000 } }}
    transparent
    backdrop="window"
    shadow
    // 覆盖全屏 App：普通窗口只属于桌面 Space，热键唤起时会把用户带回桌面。
    // aboveDock（NSStatusWindowLevel）+ workspaces="all" 让启动器浮在别人的
    // 全屏 Space 之上，不切 Space；floating 在部分全屏 App 上会被压住。
    level="aboveDock"
    workspaces="all"
    activate
    focusable
    resizable
    closable={false}
    minimizable
    maximizable
    taskbar
    closeOnEscape={false}
    closeOnBlur={false}
    defaultSize={{ width: 820, height: 604 }}
    minSize={{ width: 640, height: 420 }}
    defaultPosition="center"
    // 类 uTools：启动后静默驻留菜单栏 / 托盘，不弹启动器。
    // 必须在首帧前 hide：nsh 的 hide() 会把 Waiting 状态标记为 Done 阻止首帧显示，
    // 晚了就会闪一下。更重要的是——窗口若启动即显示在桌面 Space，切到别人的
    // 全屏 Space 后 show() 一个「已显示」的窗口只是提到前面，不会重新进当前 Space，
    // 热键就像没反应。启动即隐藏，showLauncher 从隐藏态唤起，与剪贴板同一可靠路径。
    ref={(node) => node.hide()}
  >
    {App}
  </Window>
));
