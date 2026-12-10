// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.quick-launch";

export const manifest: PluginManifest = {
    name: "快速启动",
    description: "系统命令与常用动作快速执行",
    icon: "launcher",
    keywords: ['快速', '启动', '脚本', '动作'],
    prefixes: ['ql'],
    type: "jsx",
    form: "window",
    window: { width: 1000, height: 740, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "快速启动",
        description: "系统命令与常用动作快速执行",
        keywords: ['快速', '启动', '脚本', '动作'],
        cmds: ['ql', '快速启动', '运行'],
        recommendMatchers: [{'kind': 'text', 'weight': 0.2}],
      },
    ];
