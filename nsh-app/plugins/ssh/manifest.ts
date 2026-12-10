// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";

export const id = "com.qingqi.ssh";

export const manifest: PluginManifest = {
    name: "远程管理",
    description: "SSH 多会话终端与 SFTP 文件浏览",
    icon: "remote",
    keywords: ['ssh', '终端', '远程', 'sftp', '服务器'],
    prefixes: ['ssh'],
    type: "jsx",
    form: "window",
    window: { width: 1200, height: 820, minWidth: 760, minHeight: 520, multiple: false, idleTimeoutSecs: 300 },
    inline: { defaultHeight: 320 },
    restore: "windows",
  };

export const features: FeatureDescriptor[] = [
      {
        id: "open",
        title: "远程管理",
        description: "SSH 多会话终端与 SFTP 文件浏览",
        keywords: ['ssh', '终端', '远程', 'sftp', '服务器'],
        cmds: ['ssh', '远程'],
        recommendMatchers: [],
      },
    ];
