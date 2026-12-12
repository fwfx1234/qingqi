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
import { Text, View } from "nsh";
import { definePlugin } from "../sdk";
import { StatusBar } from "../ui/Controls";
import { ConfirmDialog } from "../ui/states";
import { webNotice } from "../core/webplugins";
import { InstallBar, WorkbenchToolbar } from "./workbench/Toolbar";
import { ReleaseIndex } from "./workbench/ReleaseIndex";
import { PluginList } from "./workbench/PluginList";
import { PluginDetail } from "./workbench/PluginDetail";
import { rows, useWorkbench } from "./workbench/model";

export function PluginWorkbenchView() {
  const model = useWorkbench();

  return (
    <View class="flex-1 flex-col">
      <WorkbenchToolbar model={model} />
      <InstallBar model={model} />
      <ReleaseIndex model={model} />

      <View class="flex-1 flex-row overflow-hidden">
        <PluginList model={model} />
        <PluginDetail model={model} />
      </View>

      <StatusBar
        left={`${rows().length} 个插件 · 运行期 ${model.runtimePlugins().length} 个`}
        right={<Text class="text-[10px] text-ink-3">{model.notice() || webNotice() || "外置插件装好后点「加载外置插件」才会进入启动器"}</Text>}
      />

      <ConfirmDialog
        open={model.confirmUnload()}
        title="卸载插件？"
        body="已安装的 web 插件会删掉安装目录；运行期模板插件只在本次运行内摘掉，文件仍保留。"
        confirmLabel="卸载"
        danger
        onConfirm={() => void model.unload()}
        onCancel={() => model.confirmUnload.set(false)}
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
