/**
 * `definePlugin` —— 插件定义构造器。
 *
 * 只做默认值归一与元数据校验，不产生任何副作用（不注册命令、不打开文件）。
 * 插件入口文件默认导出它的返回值即可：
 *
 * ```ts
 * export default definePlugin({ id: "com.example.x", manifest: { ... }, ... });
 * ```
 */
import type { JSX } from "nsh";
import type {
  FeatureDescriptor,
  PluginContext,
  PluginDefinition,
  PluginManifest,
  PluginSnapshot,
  TemplateHandler,
} from "./types";

/**
 * `definePlugin` 的输入：与 {@link PluginDefinition} 相同，但 manifest 不必带 apiVersion
 * （由构造器补齐为 `"1.0"`）。
 *
 * 这里逐字段声明而不是用 `Omit<...>`，因为映射类型会丢掉 JSDoc：
 * 插件作者在 IDE 里写 `definePlugin({ ... })` 时，每个字段都必须有 hover 提示。
 */
export interface PluginInput {
  /** 反向域名 id，全局唯一，如 `"com.example.hello"`。 */
  id: string;
  /** 插件清单。`apiVersion` 可省略，由构造器补为 `"1.0"`。 */
  manifest: PluginManifest;
  /** 功能入口声明：决定命令目录里出现哪些可搜索项。 */
  contributes?: { features?: FeatureDescriptor[] };
  /** 模板型插件的功能处理表，键为 feature id。 */
  template?: Record<string, TemplateHandler>;
  /** 插件激活时调用（每次打开会话）。可异步。 */
  activate?(ctx: PluginContext): void | Promise<void>;
  /**
   * 常驻后台服务启动钩子：`manifest.background: true` 时在宿主启动时调用一次，
   * 窗口关闭或启动器隐藏都不会中断。未实现时回退调用 `activate`。
   */
  startBackground?(ctx: PluginContext): void | Promise<void>;
  /**
   * 常驻后台服务停止钩子：宿主退出或插件被禁用时调用，释放监听与订阅。
   * 未实现时回退调用 `deactivate`。
   */
  stopBackground?(ctx: PluginContext): void | Promise<void>;
  /** JSX 插件的渲染入口。返回要在启动器或独立窗口里显示的 UI。 */
  render?(ctx: PluginContext): JSX.Element | Promise<JSX.Element>;
  /** 生成会话快照；宿主重启后交给 {@link PluginInput.restore}。 */
  snapshot?(ctx: PluginContext): PluginSnapshot | Promise<PluginSnapshot>;
  /** 从快照恢复会话。 */
  restore?(ctx: PluginContext, snapshot: PluginSnapshot): void | Promise<void>;
  /** 插件停用时调用；应释放所有订阅与定时器。 */
  deactivate?(ctx: PluginContext): void | Promise<void>;
}

/**
 * 构造一个插件定义。
 *
 * 自动补齐的 manifest 默认值：
 * - `apiVersion: "1.0"` · `type: "jsx"` · `form: "inline"` · `restore: "windows"`
 * - `keywords: []` · `prefixes: []`
 *
 * @param input 插件定义对象。IDE 会逐字段提示含义与示例。
 * @returns 归一化后的 {@link PluginDefinition}。
 * @throws Error plugin id 格式非法；features 存在重复 id。
 *
 * @example
 * ```tsx
 * import { definePlugin } from "@qingqi/sdk";
 *
 * export default definePlugin({
 *   id: "com.example.hello",
 *   manifest: { name: "你好", description: "示例插件", icon: "zap" },
 *   contributes: { features: [{ id: "open", title: "你好", cmds: ["你好"] }] },
 *   render: ({ input }) => <Text>{input || "输入点什么"}</Text>,
 * });
 * ```
 */
export function definePlugin(input: PluginInput): PluginDefinition {
  const manifest = {
    apiVersion: "1.0",
    type: "jsx",
    form: "inline",
    restore: "windows",
    keywords: [],
    prefixes: [],
    ...input.manifest,
  } as PluginDefinition["manifest"];

  if (!input.id || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(input.id)) {
    throw new Error(`invalid plugin id: ${input.id}`);
  }

  const features = input.contributes?.features;
  if (features) {
    const seen = new Set<string>();
    for (const feature of features) {
      if (seen.has(feature.id)) {
        throw new Error(`duplicate feature id in ${input.id}: ${feature.id}`);
      }
      seen.add(feature.id);
    }
  }

  return { ...input, manifest } as PluginDefinition;
}
