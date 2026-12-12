// 基座启动流程：宿主钩子、设置钩子、运行时钩子、目录、后台服务、窗口快照。
//
// 只跑一次（`booted` 闸门）；偏好加载完成后由 AppShell 调用。
import { effect } from "nsh";
import { DEFINITIONS, allDefinitions, definitionOf } from "../../core/registry";
import { packageVersion } from "../../core/packages";
import { installRuntimeHooks, restoreSnapshots, syncBackgroundServices } from "../../core/runtime";
import { installHostHooks } from "../../core/host";
import { installSettingsHooks, isPluginEnabled } from "../../core/prefs";
import { loadFrecency, rebuildCatalog } from "../../core/catalog";
import { loadAppIndex, scanAppIndex } from "../../core/app-index";
import { trayItems } from "./tray";
import { PluginWindow } from "../PluginWindow";

let booted = false;

/** 执行一次基座启动；重复调用直接返回。 */
export function boot(): void {
  if (booted) return;
  booted = true;
  installHostHooks({
    // 独立窗口的插件视图由宿主层提供，core 运行时只管开窗参数与生命周期。
    renderPluginWindow: ({ pluginId, featureId, windowId }) => (
      <PluginWindow pluginId={pluginId} featureId={featureId} windowId={windowId} />
    ),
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
  // 软件索引属于宿主基座，不属于启动器视图：先读缓存，再后台探查。
  // 挂在 Launcher 的 effect 里会让「换掉 UI 层」连带丢掉索引能力。
  loadAppIndex();
  scanAppIndex();
  // 后台服务与窗口无关：启动器还没显示、剪贴板窗口没打开时也要开始采集。
  syncBackgroundServices(allDefinitions());
  // 运行期 template 插件只在插件工作台点「重新加载」时才扫描注册（见 PluginWorkbench）；
  // 打包后随宿主只带内置插件，外置插件一律手动加载，不在启动时自动进启动器目录。
  // 装 / 卸插件只动 loader 版本号，目录跟着重算，不重编译宿主。
  effect(() => {
    packageVersion();
    rebuildCatalog(allDefinitions(), isPluginEnabled);
  });
  rebuildCatalog(allDefinitions(), isPluginEnabled);
  void restoreSnapshots();
}
