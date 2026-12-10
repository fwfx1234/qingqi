// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.anti-peeping";

export const manifest: PluginManifest = {
    name: "防窥屏",
    description: "全屏遮盖屏幕内容",
    icon: "shield",
    keywords: ['防窥', '遮罩', '隐私'],
    prefixes: ['ap'],
    type: "jsx",
    form: "window",
    window: { width: 1080, height: 620, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "防窥屏",
        description: "全屏遮盖屏幕内容",
        keywords: ['防窥', '遮罩', '隐私'],
        cmds: ['防窥', '遮罩'],
        recommendMatchers: [],
      },
    ];
