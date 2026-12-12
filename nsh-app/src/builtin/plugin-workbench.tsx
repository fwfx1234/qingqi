import { Text, View } from "nsh";
import { definePlugin } from "../sdk";
import { StatusBar } from "../ui/Controls";
import { ConfirmDialog } from "../ui/states";
import { installedPackages, packageNotice } from "../core/packages";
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
        left={`${rows().length} 个插件 · 运行期 ${installedPackages().length} 个`}
        right={<Text class="text-[10px] text-ink-3">{model.notice() || packageNotice() || "通过 .nshpkg 安装外置插件"}</Text>}
      />

      <ConfirmDialog
        open={model.confirmUnload()}
        title="卸载插件？"
        body="将关闭插件实例并删除已安装的原生包，插件用户数据保留。"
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
    description: "安装、管理、加载与测试插件",
    icon: "zap",
    keywords: ["插件", "插件管理", "工作台", "打包", "加载", "plugin"],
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
        description: "插件安装 / 启用 / 加载 / 测试",
        keywords: ["插件", "插件管理", "工作台", "plugin", "打包"],
        cmds: ["插件工作台", "插件管理", "workbench", "pw"],
      },
    ],
  },
  render() {
    return <PluginWorkbenchView />;
  },
});
