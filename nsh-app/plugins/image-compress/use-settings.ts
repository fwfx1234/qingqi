// 图片压缩的参数与偏好：格式 / 质量 / 尺寸 / alpha / 自动保存 / 输出目录。
//
// 参数记在插件 store（宿主设置，跨插件共享）；本文件只负责偏好，不碰队列与压缩流程。
import { effect } from "nsh";
import type { Qingqi } from "../../src/sdk/types";
import { outputDir as resolveOutputDir } from "../../src/ui/pick";
import { persistent } from "../../src/ui/state";
import { ID, type Format } from "./types";

/** 宿主共享的参数键：记住上次使用的格式 / 质量 / alpha。 */
const SETTINGS_KEY = "image.settings";
/** 输出目录缺失时的兜底文案，与宿主设置里的默认目录一致。 */
const DEFAULT_DIR = "~/Pictures/Qingqi";

/** 参数模型：在 `useImageCompress` 里调用一次。 */
export function useSettings(qingqi: Qingqi | undefined) {
  const format = persistent<Format>(ID, "format", "jpeg");
  const quality = persistent<number>(ID, "quality", 80);
  const dimension = persistent<number>(ID, "dimension", 2048);
  const alpha = persistent<boolean>(ID, "alpha", true);
  const autoSave = persistent<boolean>(ID, "autoSave", true);
  const outputDir = persistent<string>(ID, "outputDir", "");
  const savedSettings = persistent<boolean>(ID, "savedSettings", false);

  // 偏好：输出目录与上次使用的参数（宿主设置，跨插件共享）。
  effect(() => {
    if (!qingqi || savedSettings()) return;
    savedSettings.set(true);
    // 固定宿主引用，异步回调里不再依赖外层可变的参数收窄。
    const host = qingqi;
    void (async () => {
      outputDir.set(await resolveOutputDir(host));
      const saved = await host.store.get<{ format: Format; quality: number; alpha: boolean }>(SETTINGS_KEY);
      if (saved?.format) format.set(saved.format);
      if (typeof saved?.quality === "number") quality.set(saved.quality);
      if (typeof saved?.alpha === "boolean") alpha.set(saved.alpha);
    })();
  });

  const persist = () => {
    void qingqi?.store.set(SETTINGS_KEY, { format: format(), quality: quality(), alpha: alpha() });
  };

  const dir = () => outputDir() || DEFAULT_DIR;
  const settingsLabel = () =>
    `${format().toUpperCase()} ${quality()} · ${alpha() ? "保留 alpha" : "压平 alpha"} · ${autoSave() ? "自动保存" : "仅压缩"}`;

  return {
    format,
    quality,
    dimension,
    alpha,
    autoSave,
    dir,
    persist,
    settingsLabel,
  };
}

/** 参数模型类型。 */
export type SettingsModel = ReturnType<typeof useSettings>;
