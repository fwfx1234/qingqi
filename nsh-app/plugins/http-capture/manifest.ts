// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.http-capture";

export const manifest: PluginManifest = {
    name: "HTTP 抓包",
    description: "本地代理抓包 · 按域名与状态码筛选",
    icon: "capture",
    keywords: ['抓包', '代理', 'http', 'https', 'har'],
    prefixes: ['cap'],
    type: "jsx",
    form: "window",
    window: { width: 1200, height: 800, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "HTTP 抓包",
        description: "本地代理抓包 · 按域名与状态码筛选",
        keywords: ['抓包', '代理', 'http', 'https', 'har'],
        cmds: ['抓包', 'capture'],
        recommendMatchers: [],
      },
    ];
