// 内置插件：关于QingQi。
import { definePlugin } from "../sdk";
import { About } from "../pages/About";

export default definePlugin({
  id: "com.qingqi.about",
  manifest: {
    name: "关于QingQi",
    description: "版本、技术栈与构建信息",
    icon: "about",
    keywords: ["关于", "版本", "更新"],
    prefixes: ["about"],
    type: "jsx",
    form: "window",
    window: { width: 500, height: 420, minWidth: 420, minHeight: 400, multiple: false, idleTimeoutSecs: 300 },
    restore: "none",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "关于QingQi",
        description: "版本、技术栈与构建信息",
        keywords: ["关于", "版本"],
        cmds: ["about", "关于"],
        recommendMatchers: [],
      },
    ],
  },
  render() {
    return <About />;
  },
});
