// 插件 web 入口的公共装配：装桥 → 用桥上下文渲染插件界面。
//
// 每个插件只需要一个三行的 `web.tsx`：
//   import plugin from "./index";
//   import { mountWebPlugin } from "../../src/sdk/web-entry";
//   mountWebPlugin("com.qingqi.qr-code", plugin);
//
// 这样同一份 view.tsx 既能随宿主编译（内联/窗口），也能单独打成 web 包分发。
import { mount } from "nsh";
import type { PluginDefinition } from "./types";
import { announceReady, createWebContext, installWebBridge } from "./web-bridge";

/**
 * 在 web 目标里挂载插件界面。
 * @param id 插件 id。
 * @param plugin 插件定义（`definePlugin` 的产物）。
 */
export function mountWebPlugin(id: string, plugin: PluginDefinition): void {
  installWebBridge();
  const render = plugin.render;
  if (!render) throw new Error(`插件 ${id} 没有 render，不能作为 web 插件发布`);
  mount(() => render(createWebContext(id)) as never);
  // 宿主据此撤掉加载层；等两帧，确保第一帧已经画出来。
  announceReady();
}
