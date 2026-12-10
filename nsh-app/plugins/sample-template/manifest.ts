// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.sample-template";

export const manifest: PluginManifest = {
    name: "时间戳换算",
    description: "把时间戳或日期换算成多种格式",
    icon: "zap",
    keywords: ["时间戳", "timestamp", "日期"],
    prefixes: ["ts"],
    type: "template",
    form: "inline",
    template: { mode: "list" },
    inline: { defaultHeight: 300 },
    restore: "none",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "convert",
        title: "时间戳换算",
        description: "时间戳 ↔ 日期，毫秒与秒互转",
        keywords: ["时间戳", "日期"],
        cmds: ["ts", "时间戳"],
        recommendMatchers: [{ kind: "timestamp", weight: 1.4 }],
      },
    ];
