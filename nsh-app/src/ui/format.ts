// 共享格式化工具：宿主界面与插件统一使用，避免各插件重复手写字节/头信息解析。
// 参数默认值对齐抓包面板的历史显示习惯，调用方可按场景调整小数位与零值文案。

/**
 * 把字节数格式化成带单位的短文本。
 * @param value 字节数。
 * @param kbDecimals KB 档保留的小数位，默认 1。
 * @param mbDecimals MB 档保留的小数位，默认 2。
 * @param zeroText 小于等于 0 时显示的文案，默认破折号。
 * @returns 形如 `"512 B"` / `"12.3 KB"` / `"1.25 MB"` 的文本。
 */
export function formatBytes(value: number, kbDecimals = 1, mbDecimals = 2, zeroText = "—"): string {
  if (value <= 0) return zeroText;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(kbDecimals)} KB`;
  return `${(value / 1024 / 1024).toFixed(mbDecimals)} MB`;
}

/**
 * 把原始 HTTP 头文本解析成键值对数组。
 * @param raw 以 CRLF/LF 分隔、首行为状态行的原始头文本。
 * @returns 头名与头值组成的数组；无冒号的行被忽略。
 */
export function headerLines(raw: string): { name: string; value: string }[] {
  return raw
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.includes(":"))
    .map((line) => {
      const index = line.indexOf(":");
      return { name: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
    });
}
