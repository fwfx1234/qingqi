// JSON 语法高亮的纯分词逻辑：把文本切成带语义色的片段。
// UI 组件 JsonCode 只负责渲染，这里可独立测试与复用。

export interface JsonSpan {
  /** 片段文本。 */
  text: string;
  /** 语义色 class（`text-primary` 键 / `text-success` 字符串 / `text-destructive` 数字等）。 */
  cls: string;
}

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

/**
 * 把一段 JSON 按行切成带颜色的片段。
 * @param text JSON 文本。
 * @returns 每行的片段数组。
 */
export function tokenizeJson(text: string): JsonSpan[][] {
  const lines = text.split("\n");
  return lines.map((line) => {
    const spans: JsonSpan[] = [];
    let last = 0;
    JSON_TOKEN.lastIndex = 0;
    for (let m = JSON_TOKEN.exec(line); m; m = JSON_TOKEN.exec(line)) {
      if (m.index > last) spans.push({ text: line.slice(last, m.index), cls: "text-ink-2" });
      if (m[1] !== undefined) {
        const isKey = m[2] !== undefined;
        spans.push({ text: m[1], cls: isKey ? "text-primary" : "text-success" });
        if (isKey) spans.push({ text: m[2], cls: "text-ink-2" });
      } else if (m[3] !== undefined) {
        spans.push({ text: m[3], cls: "text-destructive" });
      } else {
        spans.push({ text: m[4], cls: "text-destructive" });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) spans.push({ text: line.slice(last), cls: "text-ink-2" });
    return spans;
  });
}
