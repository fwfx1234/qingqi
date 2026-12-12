// 二维码的展示格式化：内容类型与时间文案。
//
// 与数据模型分开：types.ts 只留类型 / 常量，这里只留纯函数。
/** 内容类型：只用于「网址 / WiFi / 名片 / 文本」这类展示文案。 */
export function kindOf(text: string): string {
  const value = text.trim();
  if (/^https?:\/\//i.test(value)) return "网址";
  if (/^wifi:/i.test(value)) return "WiFi";
  if (/^begin:vcard/i.test(value)) return "名片";
  if (/^(mailto:|tel:|smsto:)/i.test(value)) return "联系方式";
  return "文本";
}

/** 时间戳 → `14:32` 这种展示文案。 */
export function clockOf(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
