// 快速启动的展示格式化：运行时间与输出行数。
//
// 与数据模型分开：types.ts 只留类型 / 默认动作，这里只留纯函数。
/** 时间戳 → `11-04 10:41`。 */
export function stampOf(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 输出行数；空串记 0 行，避免把「还没有输出」显示成 1 行。 */
export function lineCount(text: string): number {
  return text ? text.split("\n").length : 0;
}
