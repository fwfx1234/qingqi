// 二维码的展示格式化：只留内容类型文案，纯函数、无副作用。
/** 内容类型：用于状态栏的「网址 / WiFi / 名片 / 文本」提示。 */
export function kindOf(text: string): string {
  const value = text.trim();
  if (/^https?:\/\//i.test(value)) return "网址";
  if (/^wifi:/i.test(value)) return "WiFi";
  if (/^begin:vcard/i.test(value)) return "名片";
  if (/^(mailto:|tel:|smsto:)/i.test(value)) return "联系方式";
  return "文本";
}
