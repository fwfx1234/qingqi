// 图片压缩的数据模型：格式、状态、队列项与参数选项。
//
// 这里只放类型与常量；展示格式化在 ./format.ts。
export type Format = "png" | "jpeg" | "webp";
export type State = "pending" | "done" | "failed";
/** 插件 id：持久状态的隔离键。 */
export const ID = "com.qingqi.image-compress";

export interface Item {
  /** 源文件绝对路径。 */
  path: string;
  name: string;
  /** 源图尺寸（Rust probe 读取）。 */
  width: number;
  height: number;
  original: number;
  compressed: number;
  /** 压缩后尺寸。 */
  outWidth: number;
  outHeight: number;
  state: State;
  error: string;
  output: string;
}

/** 参数条的格式顺序（设计稿 s11：JPEG / PNG / WebP）。 */
export const FORMAT_OPTIONS: { value: Format; label: string }[] = [
  { value: "jpeg", label: "JPEG" },
  { value: "png", label: "PNG" },
  { value: "webp", label: "WebP" },
];
