// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.display-optimizer";

export const manifest: PluginManifest = {
    name: "外接屏优化",
    description: "为外接 2K 显示器启用真正的 HiDPI",
    icon: "display",
    keywords: ['显示器', 'hidpi', '缩放', '外接屏'],
    prefixes: ['dp'],
    type: "jsx",
    form: "window",
    window: { width: 860, height: 560, minWidth: 720, minHeight: 424, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "外接屏优化",
        description: "为外接 2K 显示器启用真正的 HiDPI",
        keywords: ['显示器', 'hidpi', '缩放', '外接屏'],
        cmds: ['显示', 'hidpi'],
        recommendMatchers: [],
      },
    ];
