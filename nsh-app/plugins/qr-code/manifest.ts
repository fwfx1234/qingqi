// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.qr-code";

export const manifest: PluginManifest = {
    name: "二维码",
    description: "文本生成二维码，或从图片识别",
    icon: "qr",
    keywords: ['二维码', 'qr', '扫码', '识别'],
    prefixes: ['qr'],
    type: "jsx",
    form: "inline",
    window: { width: 900, height: 680, minWidth: 760, minHeight: 560, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 420 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "二维码",
        description: "文本生成二维码，或从图片识别",
        keywords: ['二维码', 'qr', '扫码', '识别'],
        cmds: ['qr', '二维码', '扫码'],
        recommendMatchers: [{'kind': 'url', 'weight': 1.0}, {'kind': 'image', 'weight': 0.8}],
      },
    ];
