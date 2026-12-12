// 图片压缩的展示格式化：字节数与输出文件名。
//
// 与数据模型分开：types.ts 只留类型 / 常量，这里只留可直接调用的纯函数。
import { formatBytes } from "../../src/ui/format";

/** 图片压缩沿用 KB 取整 / MB 一位小数的显示习惯。 */
export const sizeLabel = (value: number) => formatBytes(value, 0, 1);

/** 去掉扩展名，用于拼输出文件名。 */
export function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}
