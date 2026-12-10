// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.api-debugger";

export const manifest: PluginManifest = {
    name: "API 调试器",
    description: "集合 · 环境变量 · 请求编排与响应对比",
    icon: "api",
    keywords: ['api', 'http', '请求', '接口', '调试'],
    prefixes: ['api'],
    type: "jsx",
    form: "window",
    window: { width: 1200, height: 740, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "API 调试器",
        description: "集合 · 环境变量 · 请求编排与响应对比",
        keywords: ['api', 'http', '请求', '接口', '调试'],
        cmds: ['api', '接口调试'],
        recommendMatchers: [{'kind': 'url', 'weight': 0.5}],
      },
    ];
