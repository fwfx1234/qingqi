// 内置插件：系统设置（基座自身 UI，含插件管理）。
import { definePlugin } from "../sdk";
import { SystemSettings } from "../pages/SystemSettings";

export default definePlugin({
  id: "com.qingqi.settings",
  manifest: {
    name: "系统设置",
    description: "主题、快捷键、插件管理与诊断",
    icon: "settings",
    keywords: ["设置", "偏好", "插件", "热键", "主题"],
    prefixes: ["set"],
    type: "jsx",
    form: "window",
    window: { width: 1040, height: 720, minWidth: 860, minHeight: 560, multiple: false, idleTimeoutSecs: 300 },
    restore: "none",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "系统设置",
        description: "主题、快捷键、插件管理与诊断",
        keywords: ["设置", "偏好", "热键"],
        cmds: ["set", "设置", "settings"],
        recommendMatchers: [],
      },
      {
        id: "plugins",
        title: "插件管理",
        description: "启用、停用与查看插件来源",
        keywords: ["插件", "启用", "停用"],
        cmds: ["插件", "plugins"],
        recommendMatchers: [],
      },
    ],
  },
  render() {
    return <SystemSettings />;
  },
});
