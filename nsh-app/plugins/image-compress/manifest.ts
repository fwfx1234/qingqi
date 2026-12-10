// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.image-compress";

export const manifest: PluginManifest = {
    name: "图片压缩",
    description: "PNG / JPEG / WebP 批量压缩与目录导出",
    icon: "image",
    keywords: ['图片', '压缩', 'webp', 'jpeg', 'png'],
    prefixes: ['img'],
    type: "jsx",
    form: "inline",
    window: { width: 1000, height: 720, minWidth: 820, minHeight: 600, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 420 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "图片压缩",
        description: "PNG / JPEG / WebP 批量压缩与目录导出",
        keywords: ['图片', '压缩', 'webp', 'jpeg', 'png'],
        cmds: ['压缩', '图片压缩'],
        recommendMatchers: [{'kind': 'image', 'weight': 1.2}],
      },
    ];
