// 宿主 API 组合层：qingqi.* 的每个命名空间由 impl/ 下的工厂实现，这里只负责装配。
// TS 层只做参数归一与 HostError 包装，不在这里编造返回值。
// 类型契约与 JSDoc 见 ./types.ts；Rust 侧实现见 ext/qingqi-native/src/host.rs。
import { appInfo } from "nsh";
import { homedir } from "os";
import type { Qingqi } from "./types";
import { createAppApi, createDbApi, createFsApi, createSecretsApi, createStoreApi } from "./impl/foundation";
import { createClipboardApi, createDataApi, createMediaApi } from "./impl/data-media";
import {
  createCommandsApi,
  createEventsApi,
  createHotkeyApi,
  createI18nApi,
  createNetApi,
  createNotifyApi,
  createProcApi,
  createSettingsApi,
  createTrayApi,
  createWindowApi,
} from "./impl/integration";
import { createEnginesApi } from "./impl/engines";

// 保持既有导出路径：`sdk/index.ts` 与 `PluginWeb.tsx` 都从 host-api 取 isHostError。
export { isHostError } from "./errors";

/**
 * 创建按插件 id 隔离的宿主 API。
 *
 * 同一份代码在不同插件 id 下拥有独立的 store / db / secrets 文件，
 * 其他命名空间（fs、剪贴板、网络等）与宿主共享系统资源。
 *
 * @param pluginId 反向域名插件 id，如 `"com.example.hello"`。
 * @returns 绑定到该插件的 {@link Qingqi} 实例。
 *
 * @example
 * ```ts
 * const qingqi = createHostApi("com.example.hello");
 * await qingqi.store.set("lastOpen", Date.now());
 * const rows = await qingqi.clipboard.history.query({ limit: 10 });
 * ```
 */
export function createHostApi(pluginId: string): Qingqi {
  const owner = pluginId || "com.qingqi.host";
  const cleanups: (() => void)[] = [];

  const hostApi: Qingqi = {
    pluginId: owner,
    // 基础能力
    app: createAppApi(),
    fs: createFsApi(),
    store: createStoreApi(owner),
    db: createDbApi(owner),
    secrets: createSecretsApi(owner),
    clipboard: createClipboardApi(cleanups),
    data: createDataApi(),
    media: createMediaApi(),
    net: createNetApi(),
    proc: createProcApi(),
    // 宿主集成
    window: createWindowApi(owner),
    notify: createNotifyApi(),
    commands: createCommandsApi(owner),
    settings: createSettingsApi(cleanups),
    events: createEventsApi(cleanups),
    hotkey: createHotkeyApi(cleanups),
    tray: createTrayApi(owner, cleanups),
    i18n: createI18nApi(),
    // 高级引擎
    engines: createEnginesApi(owner, cleanups),
    dispose: () => {
      // 单个清理器抛错不应阻断其余资源释放，否则仍会留下悬空监听/热键。
      for (const fn of cleanups.splice(0)) {
        try {
          fn();
        } catch {
          // 卸载路径必须走完，清理失败交由宿主日志体系处理。
        }
      }
    },
  };

  return hostApi;
}

/** 运行期缓存：同一插件在一次会话里共用一份 API，避免每次能力调用都造新对象。 */
const sessionApis = new Map<string, Qingqi>();

/**
 * 取某插件当前会话的宿主 API（不存在时创建）。
 * @param pluginId 插件 id。
 * @returns 该插件的宿主 API 实例。
 */
export function cachedHostApi(pluginId: string): Qingqi {
  let api = sessionApis.get(pluginId);
  if (!api) {
    api = createHostApi(pluginId);
    sessionApis.set(pluginId, api);
  }
  return api;
}

/**
 * 插件卸载时释放其宿主 API 持有的全局资源（热键、托盘、监听等）并丢掉缓存。
 * 插件作者可能忘记自行调用 `dispose()`，由宿主在此统一兜底。
 * @param pluginId 插件 id。
 */
export function clearCachedHostApi(pluginId: string): void {
  const api = sessionApis.get(pluginId);
  if (api) {
    try {
      api.dispose();
    } catch {
      // 单个插件的清理失败不应阻断卸载。
    }
  }
  sessionApis.delete(pluginId);
}

/** 宿主自身使用的 API（设置、关于、剪贴板核心用）。 */
export const hostApi: Qingqi = createHostApi("com.qingqi.host");
export { appInfo, homedir };
