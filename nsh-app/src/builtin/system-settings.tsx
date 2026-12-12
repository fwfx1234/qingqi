// 内置插件：系统设置（基座自身 UI，插件分区仍从这里进入）。
import { definePlugin } from "../sdk";
import { SystemSettings } from "../pages/SystemSettings";

export default definePlugin({
  id: "com.qingqi.settings",
  manifest: {
    name: "系统设置",
    description: "主题、快捷键、索引与诊断",
    icon: "settings",
    keywords: ["设置", "偏好", "热键", "主题"],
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
        description: "主题、快捷键、索引与诊断",
        keywords: ["设置", "偏好", "热键"],
        cmds: ["set", "设置", "settings"],
        recommendMatchers: [],
      },
    ],
  },
  render() {
    return <SystemSettings />;
  },
});
