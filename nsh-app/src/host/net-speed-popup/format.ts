// 网速弹窗的展示格式化：菜单栏用短单位，弹窗里给一位小数。
//
// 与 `ui/format.ts` 的字节格式化不同：这里输入是「每秒」，且要保留 B/s 档。

/** 速率格式化。 */
export function formatRate(bytesPerSec: number, precise = false): string {
  if (bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) {
    return `${(bytesPerSec / 1024).toFixed(precise ? 1 : 0)} KB/s`;
  }
  return `${(bytesPerSec / 1024 / 1024).toFixed(precise ? 2 : 1)} MB/s`;
}

/** 累计流量：B → GB，保留两位。 */
export function formatTotal(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
