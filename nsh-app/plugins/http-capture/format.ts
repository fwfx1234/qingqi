// 抓包展示层的纯逻辑：分类过滤、HAR 导出结构。
import type { CaptureEntry } from "../../src/sdk/types";
import { headerLines } from "../../src/ui/format";

/** 顶部筛选分类。 */
export const FILTERS = [
  { id: "all", label: "全部" },
  { id: "xhr", label: "XHR" },
  { id: "doc", label: "文档" },
  { id: "media", label: "媒体" },
  { id: "error", label: "错误" },
];

/** 一条记录是否属于某分类（过滤与计数共用，避免两处规则走偏）。 */
export function matchesKind(entry: CaptureEntry, kind: string): boolean {
  if (kind === "all") return true;
  if (kind === "error") return entry.status >= 400 || entry.status === 0;
  if (kind === "xhr") return /\/v\d|json|api/i.test(entry.path);
  if (kind === "doc") return /html|text|xml/i.test(entry.responseHeaders);
  return /image|video|audio|font|css|js/i.test(entry.path + entry.responseHeaders);
}

/** 记录是否命中 Host 过滤（域名或路径子串）。 */
export function matchesHost(entry: CaptureEntry, host: string): boolean {
  if (!host) return true;
  return entry.host.toLowerCase().includes(host) || entry.path.toLowerCase().includes(host);
}

/** 导出 HAR 1.2：只带抓到的明文内容，HTTPS 隧道为空响应体。 */
export function harOf(entries: CaptureEntry[]) {
  return {
    log: {
      version: "1.2",
      creator: { name: "QingQi", version: "0.9.2" },
      entries: entries.map((entry) => {
        const url = `${entry.scheme}://${entry.host}${entry.path}`;
        return {
          startedDateTime: new Date().toISOString(),
          time: entry.timeMs,
          request: {
            method: entry.method,
            url,
            httpVersion: "HTTP/1.1",
            headers: headerLines(entry.requestHeaders),
            queryString: [],
            cookies: [],
            headersSize: -1,
            bodySize: entry.requestBody.length,
          },
          response: {
            status: entry.status,
            statusText: "",
            httpVersion: "HTTP/1.1",
            headers: headerLines(entry.responseHeaders),
            cookies: [],
            content: { size: entry.size, mimeType: "text/plain", text: entry.responseBody },
            redirectURL: "",
            headersSize: -1,
            bodySize: entry.size,
          },
          cache: {},
          timings: { send: 0, wait: entry.timeMs, receive: 0 },
        };
      }),
    },
  };
}
