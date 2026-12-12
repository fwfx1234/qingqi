// 插件工作台的状态机：清单合并（内置 / 构建期 / 运行期 / 已安装）+ 加载、测试、打包、
// 安装、卸载、拉 Release 索引。全部落在真实的运行期加载器上。
import { signal } from "nsh";
import type { PluginDefinition } from "../../sdk/types";
import { allDefinitions, isBuiltin } from "../../core/registry";
import {
  exportPlugin,
  installPlugin,
  loadErrors,
  loadPlugins,
  loaderVersion,
  runtimePlugins,
  unloadPlugin,
  type LoadResult,
} from "../../core/loader";
import {
  installWebPackage,
  installWebPackageFromUrl,
  refreshWebPlugins,
  removeWebPackage,
  webPackages,
} from "../../core/webplugins";
import { rebuildCatalog } from "../../core/catalog";
import {
  indexLoading,
  indexNotice,
  installFromIndex,
  installedIds,
  loadPluginIndex,
  pluginIndex,
  pluginIndexUrl,
} from "../../core/plugin-index";
import { isPluginEnabled } from "../../core/prefs";
import { hostApiFor, openPluginWindow } from "../../core/runtime";
import { pickInbox } from "../../ui/pick";

/** 清单行。 */
export interface Row {
  id: string;
  name: string;
  kind: string;
  source: "内置" | "构建期" | "运行期" | "已安装";
  enabled: boolean;
  def: PluginDefinition;
}

/**
 * 插件清单：内置、随宿主编译、运行期安装的 web 包三类合并成一张表。
 * 来源标签直接反映「从哪来」，卸载按钮只对运行期与已安装的出现。
 */
export function rows(): Row[] {
  loaderVersion();
  const runtimeIds = new Set(runtimePlugins().map((def) => def.id));
  const webIds = new Set(webPackages().map((pkg) => pkg.id));
  return allDefinitions().map((def) => ({
    id: def.id,
    name: def.manifest.name,
    kind: def.manifest.type ?? "jsx",
    source: isBuiltin(def.id)
      ? "内置"
      : webIds.has(def.id)
        ? "已安装"
        : runtimeIds.has(def.id)
          ? "运行期"
          : "构建期",
    enabled: true,
    def,
  }));
}

/** 工作台模型：在 `PluginWorkbenchView` 渲染期调用一次。 */
export function useWorkbench() {
  const selectedId = signal("");
  const results = signal<LoadResult[]>([]);
  const notice = signal("");
  const packageText = signal("");
  const sourceText = signal("");
  const confirmUnload = signal(false);
  const showIndex = signal(false);

  const selected = (): Row | undefined => rows().find((row) => row.id === selectedId());

  const reload = async () => {
    const res = await loadPlugins();
    results.set(res);
    const ok = res.filter((r) => r.ok).length;
    notice.set(`已扫描 ${res.length} 个运行期插件，成功 ${ok} 个`);
  };

  const test = () => {
    const row = selected();
    if (!row) return;
    openPluginWindow(row.id, "open");
    notice.set(`已在独立窗口测试「${row.name}」`);
  };

  const pack = async () => {
    const row = selected();
    if (!row) return;
    try {
      const file = await exportPlugin(row.def);
      packageText.set(file);
      notice.set(`已打包到 ${file}`);
    } catch (error) {
      notice.set(`打包失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const install = async () => {
    try {
      const dir = await installPlugin(packageText());
      notice.set(`已安装到 ${dir}，点「重新加载」生效`);
      await reload();
    } catch (error) {
      notice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** 装一个 web 插件：`https://` 走下载，其余当本地 `.nshplug` 路径。 */
  const installWeb = async () => {
    const source = sourceText().trim();
    if (!source) {
      notice.set("填一个 .nshplug 路径或下载地址");
      return;
    }
    try {
      const pkg = /^https?:\/\//.test(source)
        ? await installWebPackageFromUrl(source, "")
        : await installWebPackage(source);
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(`已安装「${pkg.name}」${pkg.version ?? ""}`);
    } catch (error) {
      notice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /**
   * 手动安装：系统选择器挑本地 `.nshplug`，落到临时目录后交给宿主解包。
   * 与粘贴路径相比，这样用户不必知道数据目录在哪。
   */
  const installPicked = async () => {
    try {
      const files = await pickInbox(hostApiFor("com.qingqi.workbench"), {
        filters: [{ name: "QingQi 插件包", extensions: ["nshplug"] }],
        multiple: false,
        maxSize: 128 * 1024 * 1024,
      });
      if (!files.length) {
        notice.set("已取消选择");
        return;
      }
      const pkg = await installWebPackage(files[0].path);
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(`已安装「${pkg.name}」${pkg.version ?? ""}`);
    } catch (error) {
      notice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** 重新扫描外置插件目录（`.nshplug` 解包后的运行期插件）。 */
  const reloadWeb = async () => {
    sourceText.set("");
    await refreshWebPlugins();
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    notice.set(`已加载 ${webPackages().length} 个外置插件`);
  };

  /** 打开 Release 索引并拉一次。 */
  const browseIndex = () => {
    showIndex.set(true);
    void loadPluginIndex();
  };

  /** 从索引装一个插件。 */
  const installIndexed = (entry: { id: string }) => {
    const found = pluginIndex().find((item) => item.id === entry.id);
    if (!found) return;
    void installFromIndex(found).then((message) => {
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(message);
    });
  };

  /** 卸载：web 包装接删目录，模板/运行期插件只从本次运行里摘掉。 */
  const unload = async () => {
    const row = selected();
    if (!row) return;
    if (row.source === "已安装") {
      await removeWebPackage(row.id);
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(`已卸载「${row.name}」并删除文件`);
    } else {
      unloadPlugin(row.id);
      notice.set(`已卸载「${row.name}」（本次运行生效）`);
    }
    confirmUnload.set(false);
  };

  return {
    selectedId,
    results,
    notice,
    packageText,
    sourceText,
    confirmUnload,
    showIndex,
    selected,
    reload,
    test,
    pack,
    install,
    installWeb,
    installPicked,
    reloadWeb,
    browseIndex,
    installIndexed,
    unload,
    loadErrors,
    runtimePlugins,
    pluginIndex,
    pluginIndexUrl,
    indexLoading,
    indexNotice,
    installedIds,
  };
}

/** 模型类型：视图组件按需接收。 */
export type WorkbenchModel = ReturnType<typeof useWorkbench>;
