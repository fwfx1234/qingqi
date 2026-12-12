// 主窗口的内容组件：加载偏好、拉起基座、挂上托盘 / 热键 / Dock / 退出等宿主效果，
// 最后渲染启动器。窗口本身的形态（毛玻璃、level、隐藏时机）在 App.tsx 的 mount 里。
import { View, effect, setColorScheme } from "nsh";
import { allDefinitions } from "../../core/registry";
import { isPluginEnabled, loadPrefs, prefs, prefsReady } from "../../core/prefs";
import { rebuildCatalog } from "../../core/catalog";
import { packageVersion } from "../../core/packages";
import { syncBackgroundServices } from "../../core/runtime";
import { Launcher } from "../Launcher";
import { boot } from "./boot";
import { installTrayEffects } from "./tray";
import {
  installAppKeymap,
  installDockIconEffect,
  installHotkeyEffects,
  installLauncherKeymap,
  installQuitEffect,
  installReopenEffect,
} from "./launcher-window";

/** 主窗口内容：启动器 + 全部宿主级副作用。 */
export function AppShell() {
  effect(() => {
    void loadPrefs().then(() => boot());
  });

  // 运行期插件变化（安装/卸载/重载）+ 启用集合变化：重建命令目录，动态插件立刻可被搜索，
  // 后台服务同步启停。目录指纹一致时 rebuildCatalog 内部直接返回，重复调用不重排结果。
  effect(() => {
    packageVersion();
    if (!prefsReady()) return;
    // 读一次启用集合：禁用 / 卸载插件时也要重建目录。
    prefs().disabledPlugins;
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    // 运行期新装的后台插件立即生效，已卸载 / 禁用的立即清理。
    syncBackgroundServices(allDefinitions());
  });

  // 主题单独一个 effect：改刷新间隔、Dock 开关等无关偏好时不重建目录。
  effect(() => {
    if (!prefsReady()) return;
    setColorScheme(prefs().themeMode);
  });

  // Dock 图标、Finder 重开、全局快捷键、托盘与网速项、键盘模型、退出清理。
  // 每个都是独立 effect，互不牵连（改快捷键不该重画菜单）。
  installDockIconEffect();
  installReopenEffect();
  installHotkeyEffects();
  installTrayEffects();
  installAppKeymap();
  installLauncherKeymap();
  installQuitEffect();

  // 启动器是一整块毛玻璃卡片。模糊完全由系统材质提供（<Window backdrop="window"> →
  // macOS NSVisualEffectView / UnderWindowBackground），它按窗口背后的真实壁纸实时计算，
  // 对齐旧版 vibrancy.rs。这里只叠一层半透明底色让明暗主题都能读清文字。
  // 刻意不画任何渐变光晕：设计稿 03 的淡绿是模糊了绿色壁纸的结果，画死就成了假玻璃。
  return (
    <View
      class="flex-1 flex-col overflow-hidden bg-background/55"
      // 显式挂系统毛玻璃材质：对齐旧版 vibrancy.rs 的
      // NSVisualEffectView(underWindowBackground / behindWindow / active)。
      // 只设窗口 backdrop 在部分 macOS 版本上不会真正模糊，视图级这层是保底。
      macos={{ backdrop: { material: "underWindowBackground", blending: "behindWindow", state: "active" } }}
    >
      <Launcher />
    </View>
  );
}
