// 插件工作台的状态机：清单合并（内置 / 构建期 / 运行期 / 已安装）+ 加载、测试、打包、
// 安装、卸载、拉 Release 索引。全部落在真实的运行期加载器上。
import { signal } from "nsh";
import { run } from "process";
import type { PluginDefinition } from "../../sdk/types";
import { allDefinitions, isBuiltin } from "../../core/registry";
import {
  installPackageFromUrl,
  installPackagePath,
  pickPackagePath,
  refreshPackages,
  removePackage,
  installedPackages,
  packageVersion,
  type PackagePickKind,
} from "../../core/packages";
import { rebuildCatalog } from "../../core/catalog";
import {
  INDEX_CHANNELS,
  indexChannel,
  indexLoading,
  indexNotice,
  installFromIndex,
  installedIds,
  loadPluginIndex,
  pluginIndex,
  pluginIndexUrl,
  setIndexChannel,
  setIndexUrl,
  type PluginIndexChannel,
} from "../../core/plugin-index";
import { isPluginEnabled, setPluginEnabled } from "../../core/prefs";
import { paths } from "../../core/paths";
import { openPluginWindow } from "../../core/runtime";

/** 清单行。 */
export interface Row {
  id: string;
  name: string;
  kind: string;
  source: "内置" | "构建期" | "已安装";
  enabled: boolean;
  def: PluginDefinition;
}

/**
 * 插件清单：内置、随宿主编译、运行期安装的 nshpkg 包三类合并成一张表。
 * 来源标签直接反映「从哪来」，卸载按钮只对运行期与已安装的出现。
 */
export function rows(): Row[] {
  packageVersion();
  const installedIds = new Set(installedPackages().map((pkg) => pkg.id));
  return allDefinitions().map((def) => ({
    id: def.id,
    name: def.manifest.name,
    kind: def.manifest.type ?? "jsx",
    source: isBuiltin(def.id)
      ? "内置"
      : installedIds.has(def.id)
        ? "已安装"
        : "构建期",
    enabled: isPluginEnabled(def.id),
    def,
  }));
}

/** 工作台模型：在 `PluginWorkbenchView` 渲染期调用一次。 */
export function useWorkbench() {
  const selectedId = signal("");
  const notice = signal("");
  const sourceText = signal("");
  const confirmUnload = signal(false);
  const showIndex = signal(false);

  const selected = (): Row | undefined => rows().find((row) => row.id === selectedId());

  const reload = async () => {
    try {
      await refreshPackages();
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(`已加载 ${installedPackages().length} 个外置插件`);
    } catch (error) {
      notice.set(`加载失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const test = () => {
    const row = selected();
    if (!row) return;
    openPluginWindow(row.id, "open");
    notice.set(`已在独立窗口测试「${row.name}」`);
  };

  /** 启用/停用只写偏好，下一次打开或刷新目录时生效。 */
  const setEnabled = (row: Row, enabled: boolean) => {
    setPluginEnabled(row.id, enabled);
    notice.set(`「${row.name}」${enabled ? "已启用" : "已停用"}`);
  };

  /** 在系统文件管理器里打开外置插件目录。 */
  const openDir = () => {
    run("open", [paths.plugins]).catch(() => notice.set("无法打开插件目录"));
  };

  /** 安装一个本地路径：单包装一个，文件夹装里面全部 `.nshpkg`。 */
  const installLocal = async (path: string) => {
    const result = await installPackagePath(path);
    rebuildCatalog(allDefinitions(), isPluginEnabled);
    if (!result.installed.length) {
      notice.set(`安装失败：${result.failed[0]?.error ?? "没有找到可安装的插件包"}`);
      return;
    }
    const names = result.installed.map((pkg) => pkg.manifest.name).join("、");
    if (result.installed.length === 1 && !result.failed.length) {
      const pkg = result.installed[0];
      notice.set(`已安装「${pkg.manifest.name}」${pkg.version ?? ""}`);
    } else if (result.failed.length) {
      notice.set(`已安装 ${result.installed.length} 个（${names}），${result.failed.length} 个失败：${result.failed[0].error}`);
    } else {
      notice.set(`已安装 ${names}`);
    }
  };

  const installSource = async () => {
    const source = sourceText().trim();
    if (!source) {
      notice.set("填一个 .nshpkg / 文件夹路径或下载地址");
      return;
    }
    notice.set("正在安装…");
    try {
      if (/^https?:\/\//.test(source)) {
        const pkg = await installPackageFromUrl(source, "");
        rebuildCatalog(allDefinitions(), isPluginEnabled);
        notice.set(`已安装「${pkg.manifest.name}」${pkg.version ?? ""}`);
      } else {
        await installLocal(source);
      }
    } catch (error) {
      notice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /**
   * 手动安装：系统选择器挑本地 `.nshpkg` 或文件夹（文件夹批量装）。
   *
   * 文件和文件夹走两条独立的选择器，"选文件夹" 不会被 `.nshpkg` 扩展名过滤挡住；
   * 选中后仍走同一个 `installLocal`，只是系统面板不同。
   */
  const installPicked = async (kind: PackagePickKind = "any") => {
    try {
      const path = await pickPackagePath(kind);
      if (!path) {
        notice.set("已取消选择");
        return;
      }
      sourceText.set(path);
      notice.set("正在安装…");
      await installLocal(path);
    } catch (error) {
      notice.set(`安装失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  /** 打开 Release 索引并拉一次。 */
  const browseIndex = () => {
    showIndex.set(true);
    void loadPluginIndex();
  };

  /** 重新拉取当前渠道的索引。 */
  const loadIndex = () => loadPluginIndex();

  /** 切换 GitHub / Gitee 渠道，并立刻拉该渠道的索引。 */
  const selectChannel = (channel: PluginIndexChannel) => {
    setIndexChannel(channel);
    void loadPluginIndex();
  };

  /** 编辑当前渠道的索引地址（只影响该渠道）。 */
  const changeIndexUrl = (url: string) => setIndexUrl(url);

  /** 从索引装一个插件。 */
  const installIndexed = (entry: { id: string }) => {
    const found = pluginIndex().find((item) => item.id === entry.id);
    if (!found) return;
    void installFromIndex(found).then((message) => {
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(message);
    });
  };

  /** 关闭实例并删除原生包。 */
  const unload = async () => {
    const row = selected();
    if (!row) return;
    try {
      await removePackage(row.id);
      rebuildCatalog(allDefinitions(), isPluginEnabled);
      notice.set(`已卸载「${row.name}」并删除包文件`);
    } catch (error) {
      notice.set(`卸载失败：${error instanceof Error ? error.message : String(error)}`);
    }
    confirmUnload.set(false);
  };

  return {
    selectedId,
    notice,
    sourceText,
    confirmUnload,
    showIndex,
    selected,
    reload,
    test,
    setEnabled,
    openDir,
    installSource,
    installPicked,
    browseIndex,
    loadIndex,
    selectChannel,
    changeIndexUrl,
    installIndexed,
    unload,
    pluginIndex,
    pluginIndexUrl,
    indexChannel,
    indexChannels: INDEX_CHANNELS,
    indexLoading,
    indexNotice,
    installedIds,
  };
}

/** 模型类型：视图组件按需接收。 */
export type WorkbenchModel = ReturnType<typeof useWorkbench>;
