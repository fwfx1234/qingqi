// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.json-parser";

export const manifest: PluginManifest = {
    name: "JSON 解析",
    description: "格式化、压缩、校验与 JSONPath 查询",
    icon: "json",
    keywords: ['json', '格式化', '校验', '压缩', 'jsonpath'],
    prefixes: ['json', 'j'],
    type: "jsx",
    form: "inline",
    window: { width: 1080, height: 420, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 420 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "JSON 解析",
        description: "格式化、压缩、校验与 JSONPath 查询",
        keywords: ['json', '格式化', '校验', '压缩', 'jsonpath'],
        cmds: ['json', '格式化', 'JSON 格式化', 'jsonpath'],
        recommendMatchers: [{'kind': 'json', 'weight': 1.2}],
      },
    ];
