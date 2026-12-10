/**
 * @qingqi/sdk —— 青柒插件开发契约（apiVersion 1.0）
 *
 * 这个包是文档 `docs/plugin-api.md` 里 `@qingqi/sdk` 的实体：
 * 插件只依赖这里的类型与 `definePlugin`，宿主能力由 `qingqi.*` 宿主 API 注入。
 *
 * 当前宿主（nsh 0.8.1 的 TSX 宿主）与插件在同一次构建里，实现位于
 * `nsh-app/src/sdk/`；发布独立 `.nshpkg` 时把 `src/sdk/` 连带此入口一起打包即可，
 * 插件侧 import 路径不变。
 *
 * - `definePlugin` —— 插件定义构造器，归一化 manifest 默认值并校验 id / feature id。
 * - `createHostApi` —— 宿主侧按插件 id 构造隔离宿主 API（store/db/secrets 隔离）。
 * - `isHostError` —— 判断异常是否宿主 API 抛出，便于按 ErrorCode 分支处理。
 * - `qingqi` —— 宿主注入的单例 API，插件内优先用 `createHostApi(pluginId)` 以拿到隔离作用域。
 *
 * 命名空间按能力域分为基础能力、宿主集成、高级引擎（`engines`）三组；
 * 所有失败统一抛 `HostError`，详情见各方法的 JSDoc。
 *
 * 类型逐项列出而不是 `export type *`，保证各 IDE 的 JSDoc hover 都能解析。
 */
export { definePlugin } from "../../nsh-app/src/sdk/define";
export type { PluginInput } from "../../nsh-app/src/sdk/define";
export { createHostApi, isHostError } from "../../nsh-app/src/sdk/host-api";
export type {
  ErrorCode,
  HostError,
  Dispose,
  Platform,
  AppInfo,
  AppPaths,
  AppAPI,
  FsEntry,
  FsAPI,
  StoreAPI,
  DbRunResult,
  DbCollection,
  DbAPI,
  SecretsAPI,
  ClipKind,
  ClipRecord,
  ClipQueryOptions,
  ClipboardHistoryAPI,
  ClipboardAPI,
  JsonErrorInfo,
  JsonValidation,
  JsonStats,
  JsonOp,
  JsonRunResult,
  TimestampInfo,
  DataAPI,
  ImageCompressOptions,
  CompressedImage,
  CompressedFile,
  ImageProbe,
  QrErrorCorrection,
  QrMatrix,
  QrPng,
  MediaAPI,
  NetResponse,
  NetRequestOptions,
  NetAPI,
  RunOptions,
  ProcessResult,
  SpawnHandle,
  ProcAPI,
  PluginForm,
  WindowAPI,
  NotifyOptions,
  NotifyAPI,
  FeatureDescriptor,
  CommandDescriptor,
  CommandsAPI,
  SettingsAPI,
  EventsAPI,
  HotkeyAPI,
  TrayAPI,
  I18nAPI,
  EngineEvent,
  DownloadTask,
  DisplayMode,
  DisplayScreen,
  DisplaySnapshot,
  CaptureEntry,
  CaptureStatus,
  RemoteSession,
  RemoteConnectOptions,
  EnginesAPI,
  HelperEvent,
  HelperHandle,
  Qingqi,
  PluginType,
  RestoreLevel,
  ManifestForm,
  PluginManifest,
  TemplateAction,
  TemplateListItem,
  TemplateHandler,
  InlineHandle,
  WindowHandle,
  PluginSnapshot,
  PluginContext,
  PluginDefinition,
} from "../../nsh-app/src/sdk/types";
