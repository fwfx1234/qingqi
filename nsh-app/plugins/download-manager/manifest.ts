// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.download-manager";

export const manifest: PluginManifest = {
    name: "下载管理器",
    description: "多任务、断点续传与速度监控",
    icon: "download",
    keywords: ['下载', '任务', '断点续传', '限速'],
    prefixes: ['dl'],
    type: "jsx",
    form: "window",
    window: { width: 1160, height: 760, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "下载管理器",
        description: "多任务、断点续传与速度监控",
        keywords: ['下载', '任务', '断点续传', '限速'],
        cmds: ['dl', '下载'],
        recommendMatchers: [{'kind': 'url', 'regex': '\\.(zip|dmg|exe|mp4|pdf)$', 'weight': 0.8}],
      },
    ];
