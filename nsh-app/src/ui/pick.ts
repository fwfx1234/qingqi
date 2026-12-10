// 系统文件选择器的统一出口。
//
// 系统选择器只回传内存字节（`PickedFile.file`），而宿主的能力（图片压缩、二维码识别等）
// 都以「本地路径」为入口。这层负责把选中的字节落到宿主的收件目录，
// 再把可复用的绝对路径交给插件 —— 落盘走 `qingqi.fs.write`（Rust 侧写字节），
// 插件不自己拼 base64，也不自己算尺寸。
import { Picker } from "nsh";
import type { PickFileFilter } from "nsh";
import type { Qingqi } from "../sdk";

/** 收件目录相对于宿主临时目录的位置。选择器回传的字节统一落在这里。 */
const INBOX = "qingqi-inbox";

/** 常见图片格式的选择器过滤器。 */
export const IMAGE_FILTER: PickFileFilter = {
  name: "图片",
  extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "heic", "avif"],
};

/** 落盘后的一份文件。 */
export interface InboxFile {
  /** 收件目录里的绝对路径，可直接交给宿主能力。 */
  path: string;
  /** 原始文件名（不含目录）。 */
  name: string;
  /** 字节数，取选择器回传的 size。 */
  bytes: number;
}

/** 去掉文件名里的非法字符，避免收件目录里出现同名覆盖或路径穿越。 */
function safeName(name: string, index: number): string {
  const cleaned = name.replace(/[/\\:*?"<>|]/g, "_").replace(/^\.+/, "");
  return cleaned || `picked-${index}`;
}

/**
 * 让用户挑选文件并落到宿主收件目录。
 *
 * 只回传 `status === "read"` 的文件：字节没读到（超过 `maxSize`）就没法交给宿主处理，
 * 直接跳过而不是给插件一个打不开的路径。
 *
 * @param qingqi 宿主能力入口。
 * @param opts 选择器选项。
 * @param opts.filters 文件类型过滤器；默认图片。
 * @param opts.multiple 是否允许多选，默认 true。
 * @param opts.maxSize 单个文件最大字节数，默认 64 MB。
 * @returns 落盘后的文件列表；用户取消选择时为空数组。
 * @throws {@link HostError} 写入收件目录失败时抛出（`E_PERMISSION`）。
 * @example
 * ```ts
 * const files = await pickInbox(qingqi, { filters: [IMAGE_FILTER] });
 * for (const file of files) {
 *   const probe = await qingqi.media.image.probe(file.path);
 * }
 * ```
 */
export async function pickInbox(
  qingqi: Qingqi,
  opts: { filters?: PickFileFilter[]; multiple?: boolean; maxSize?: number } = {}
): Promise<InboxFile[]> {
  const picked = await Picker.pickFiles({
    filters: opts.filters ?? [IMAGE_FILTER],
    multiple: opts.multiple ?? true,
    maxSize: opts.maxSize ?? 64 * 1024 * 1024,
  });
  if (!picked.length) return [];

  const paths = await qingqi.app.paths();
  const dir = `${paths.temp}/${INBOX}`;
  await qingqi.fs.mkdir(dir);

  const stamp = Date.now();
  const out: InboxFile[] = [];
  for (let index = 0; index < picked.length; index += 1) {
    const entry = picked[index];
    if (entry.status !== "read" || !entry.file) continue;
    const bytes = await entry.file.bytes();
    const path = `${dir}/${stamp}-${index}-${safeName(entry.name, index)}`;
    await qingqi.fs.write(path, bytes);
    out.push({ path, name: entry.name, bytes: entry.size });
  }
  return out;
}

/**
 * 交给宿主的输出目录：优先用户设置里的目录，否则 `~/Pictures/Qingqi`。
 *
 * @param qingqi 宿主能力入口。
 * @param key 设置键，默认 `image.output`。
 * @param fallback 设置缺失时的子目录名，默认 `Pictures/Qingqi`。
 * @returns 绝对目录路径。
 * @example
 * ```ts
 * const dir = await outputDir(qingqi);
 * ```
 */
export async function outputDir(qingqi: Qingqi, key = "image.output", fallback = "Pictures/Qingqi"): Promise<string> {
  const saved = await qingqi.settings.get<string>(key);
  if (saved && saved.trim()) return saved.trim();
  const paths = await qingqi.app.paths();
  return `${paths.home}/${fallback}`;
}
