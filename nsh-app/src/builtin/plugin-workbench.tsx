// 内置插件：插件工作台 —— 在启动器里管理插件的「加载 / 测试 / 打包」。
//
// 三个能力都落在真实的运行期加载器（core/loader.ts）上：
//   加载：扫描 <dataDir>/qingqi/plugins/*/plugin.json，校验并注册到启动器目录；
//   测试：加载后立即在独立窗口打开运行（template 插件直接渲染）；
//   打包：把插件导出成可分发的 plugin.json 包，或把包文本安装进来。
//
// 关于 .nshpkg：nsh 0.8.1 的 .nshpkg 是「整包签名 + app 自更新」格式（NSHP），
// 一个 app 只有一个 running package，TSX 宿主没有 loadPackage 入口 —— 它用来更新
// 整个 app，不是插件分发格式。插件分发用本工作台的 plugin.json 包。
import { Scroll, Text, View, effect, signal } from "nsh";
import { Button, Input } from "nsh/base";
import { definePlugin } from "../sdk";
import type { PluginDefinition } from "../sdk/types";
import { allDefinitions, isBuiltin } from "../core/registry";
import {
  exportPlugin,
  installPlugin,
  loadErrors,
  loadPlugins,
  loaderVersion,
  runtimePlugins,
  unloadPlugin,
  type LoadResult,
} from "../core/loader";
import {
  installWebPackage,
  installWebPackageFromUrl,
  refreshWebPlugins,
  removeWebPackage,
  webNotice,
  webPackages,
} from "../core/webplugins";
import { rebuildCatalog } from "../core/catalog";
import {
  indexLoading,
  indexNotice,
  installFromIndex,
  installedIds,
  loadPluginIndex,
  pluginIndex,
} from "../core/plugin-index";
import { isPluginEnabled } from "../core/prefs";
import { openPluginWindow } from "../core/runtime";
import { StatusBar, TextButton } from "../ui/Controls";
import { ConfirmDialog } from "../ui/States";

interface Row {
  id: string;
  name: string;
  kind: string;
  source: "内置" | "构建期" | "运行期" | "已安装";
  enabled: boolean;
  def: PluginDefinition;
}

/**
 * 插件清单：内置、随宿主编译、运行期安装的 web 包三类合并成一张表。
 *
 * 来源标签直接反映「从哪来」，卸载按钮只对运行期与已安装的出现。
 */
function rows(): Row[] {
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

export function PluginWorkbenchView() {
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

  return (
    <View class="flex-1 flex-col">
      {/* 工具条 */}
      <View class="flex-row items-center gap-3 border-b border-border px-5 py-3">
        <Text class="text-[13px] font-semibold text-foreground">插件工作台</Text>
        <Text class="text-[11px] text-ink-3">加载 / 测试 / 打包运行期插件</Text>
        <View class="flex-1" />
        <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void reload()}>
          <Text class="text-[11.5px] text-foreground">重新加载</Text>
        </Button>
      </View>

      {/* 安装条：本地 .nshplug 路径，或 Release 上的下载地址 */}
      <View class="flex-row items-center gap-2 border-b border-border bg-muted/40 px-5 py-2.5">
        <Text class="shrink-0 text-[11px] text-ink-2">安装插件包</Text>
        <Input
          testID="web-plugin-source"
          value={sourceText()}
          onChange={({ value }) => sourceText.set(value)}
          placeholder=".nshplug 路径，或 https://github.com/…/xxx.nshplug"
          class="h-8 flex-1 rounded-(--radius-control) border border-input bg-card px-2.5 font-mono text-[11px] text-foreground"
        />
        <Button
          testID="web-plugin-install"
          class="rounded-(--radius-control) bg-primary px-3 py-1.5"
          onPress={() => void installWeb()}
        >
          <Text class="text-[11.5px] text-primary-foreground">安装</Text>
        </Button>
        <Button
          class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
          onPress={() => {
            sourceText.set("");
            void refreshWebPlugins();
            notice.set("已重扫安装目录");
          }}
        >
          <Text class="text-[11.5px] text-foreground">重扫</Text>
        </Button>
        <Button
          testID="plugin-index-load"
          class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
          onPress={() => {
            showIndex.set(true);
            void loadPluginIndex();
          }}
        >
          <Text class="text-[11.5px] text-foreground">浏览 Release</Text>
        </Button>
      </View>

      {/* Release 上的官方插件：装好即进目录 */}
      <If when={showIndex()}>
        <View class="gap-1 border-b border-border px-5 py-2.5">
          <View class="flex-row items-center gap-2">
            <Text class="text-[11px] font-medium text-ink-2">官方插件</Text>
            <Text class="flex-1 text-[10px] text-ink-3">
              {indexLoading() ? "拉取中…" : indexNotice() || "来自 GitHub Release 的 plugins.json"}
            </Text>
          </View>
          <Each of={pluginIndex()} key={(entry) => entry.id}>
            {(entry) => (
              <View class="flex-row items-center gap-2 py-1">
                <Text class="w-40 shrink-0 text-[11.5px] text-foreground">{entry().name}</Text>
                <Text class="w-14 shrink-0 font-mono text-[10px] text-ink-3">{entry().version}</Text>
                <Text class="flex-1 text-[10.5px] text-ink-3" style={{ numberOfLines: 1 }}>
                  {entry().description}
                </Text>
                <If when={installedIds().has(entry().id)}>
                  <Text class="text-[10px] text-primary">已安装</Text>
                </If>
                <If when={!installedIds().has(entry().id)}>
                  <TextButton
                    label="安装"
                    onPress={() => {
                      void installFromIndex(entry()).then((message) => {
                        rebuildCatalog(allDefinitions(), isPluginEnabled);
                        notice.set(message);
                      });
                    }}
                  />
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>

      <View class="flex-1 flex-row overflow-hidden">
        {/* 左：插件列表 */}
        <View class="w-[42%] flex-col border-r border-border">
          <Scroll class="flex-1 px-3 py-3">
            <Each of={rows()} key={(row) => row.id}>
              {(row) => (
                <View
                  class="mb-1.5 rounded-(--radius-card) border px-3 py-2.5"
                  classList={{
                    "border-input bg-card": selectedId() === row().id,
                    "border-transparent bg-transparent": selectedId() !== row().id,
                  }}
                  onPress={() => selectedId.set(row().id)}
                >
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1 text-[12.5px] font-medium text-foreground">{row().name}</Text>
                    <Text class="rounded bg-muted px-1.5 py-0.5 text-[10px] text-ink-3">{row().source}</Text>
                  </View>
                  <Text class="mt-1 text-[10.5px] text-ink-3">{row().id} · {row().kind}</Text>
                </View>
              )}
            </Each>
          </Scroll>
        </View>

        {/* 右：详情与操作 */}
        <View class="flex-1 flex-col gap-3 px-5 py-4">
          <If when={selected()}>
            {(row) => (
              <>
                <View class="gap-1">
                  <Text class="text-[15px] font-semibold text-foreground">{row().name}</Text>
                  <Text class="text-[11px] text-ink-3">{row().def.manifest.description}</Text>
                  <Text class="mt-1 font-mono text-[10.5px] text-ink-3">{row().id}</Text>
                </View>

                <View class="flex-row gap-2">
                  <Button class="rounded-(--radius-control) bg-primary px-3 py-1.5" onPress={test}>
                    <Text class="text-[11.5px] text-primary-foreground">测试运行</Text>
                  </Button>
                  <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void pack()}>
                    <Text class="text-[11.5px] text-foreground">打包为 JSON</Text>
                  </Button>
                  <If when={row().source === "运行期" || row().source === "已安装"}>
                    <TextButton label="卸载" tone="danger" onPress={() => confirmUnload.set(true)} />
                  </If>
                </View>

                <View class="gap-1.5">
                  <Text class="text-[11px] font-medium text-ink-2">安装插件包（粘贴 plugin.json 内容）</Text>
                  <Input
                    testID="plugin-package-input"
                    value={packageText()}
                    onChange={({ value }) => packageText.set(value)}
                    placeholder='{"id":"com.example.foo", "manifest":{...}, "template":{"open":{"mode":"doc","enter":{"op":"template","value":"{{payload}}"}}}}'
                    multiline
                    class="h-24 w-full rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[10.5px] text-foreground"
                  />
                  <View>
                    <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void install()}>
                      <Text class="text-[11.5px] text-foreground">安装并重扫</Text>
                    </Button>
                  </View>
                </View>
              </>
            )}
          </If>
          <If when={!selected()}>
            <Text class="text-[12px] text-ink-3">从左侧选一个插件</Text>
          </If>

          {/* 最近一次加载结果 */}
          <If when={results().length > 0}>
            <View class="gap-1 rounded-(--radius-card) border border-border bg-card p-3">
              <Text class="text-[11px] font-medium text-ink-2">最近扫描结果</Text>
              <Each of={results()} key={(r) => r.id}>
                {(r) => (
                  <Text class="text-[10.5px]" classList={{ "text-primary": r().ok, "text-destructive": !r().ok }}>
                    {r().ok ? "✓" : "✗"} {r().id} — {r().message}
                  </Text>
                )}
              </Each>
            </View>
          </If>
          <If when={loadErrors().length > 0}>
            <View class="gap-1 rounded-(--radius-card) border border-destructive p-3">
              <Each of={loadErrors()} key={(e) => e}>
                {(e) => <Text class="text-[10.5px] text-destructive">{e()}</Text>}
              </Each>
            </View>
          </If>
        </View>
      </View>

      <StatusBar
        left={`${rows().length} 个插件 · 运行期 ${runtimePlugins().length} 个`}
        right={<Text class="text-[10px] text-ink-3">{notice() || webNotice() || "web 插件装好即出现在启动器，无需重启"}</Text>}
      />

      <ConfirmDialog
        open={confirmUnload()}
        title="卸载插件？"
        body="已安装的 web 插件会删掉安装目录；运行期模板插件只在本次运行内摘掉，文件仍保留。"
        confirmLabel="卸载"
        danger
        onConfirm={() => void unload()}
        onCancel={() => confirmUnload.set(false)}
      />
    </View>
  );
}

export default definePlugin({
  id: "com.qingqi.workbench",
  manifest: {
    name: "插件工作台",
    description: "在运行期加载、测试与打包插件",
    icon: "zap",
    keywords: ["插件", "工作台", "打包", "加载", "plugin"],
    prefixes: ["pw"],
    type: "jsx",
    form: "window",
    window: { width: 900, height: 620, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 600 },
    restore: "windows",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "插件工作台",
        description: "运行期加载 / 测试 / 打包插件",
        keywords: ["插件", "工作台", "plugin", "打包"],
        cmds: ["插件工作台", "workbench", "pw"],
      },
    ],
  },
  render() {
    return <PluginWorkbenchView />;
  },
});
