// 内置插件：托盘设置。托盘图标与菜单由基座维护，这里只提供设置面板。
import { definePlugin } from "../sdk";
import { TraySettings } from "../pages/TraySettings";

export default definePlugin({
  id: "com.qingqi.tray",
  manifest: {
    name: "托盘管理",
    description: "托盘图标、菜单与菜单栏网速",
    icon: "tray",
    keywords: ["托盘", "网速", "菜单栏"],
    prefixes: ["tray"],
    type: "jsx",
    form: "window",
    window: { width: 480, height: 620, minWidth: 420, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    restore: "none",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "托盘管理",
        description: "菜单栏网速的展示方式与刷新间隔",
        keywords: ["托盘", "网速"],
        cmds: ["tray", "托盘"],
        recommendMatchers: [],
      },
    ],
  },
  render() {
    return <TraySettings />;
  },
});
