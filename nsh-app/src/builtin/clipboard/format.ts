// 剪贴板展示层的常量与文案：分类、图标、时间与摘要。
import type { IconName } from "../../ui/Icon";
import type { ClipKind, ClipRecord } from "../../sdk/types";

/** 顶部筛选行的分类（顺序即 ←→ 的切换顺序）。 */
export const FILTERS: { label: string; kind: ClipKind | "all" | "pinned" }[] = [
  { label: "全部", kind: "all" },
  { label: "文本", kind: "text" },
  { label: "图片", kind: "image" },
  { label: "链接", kind: "link" },
  { label: "文件", kind: "files" },
  { label: "置顶", kind: "pinned" },
];

/** 首屏加载条数；向下滚动到底部时按页追加，避免一次渲染几百行。 */
export const PAGE_SIZE = 40;

/** 记录类型的图标。 */
export const ICON_FOR: Record<ClipKind, IconName> = {
  text: "clipboard",
  image: "image",
  files: "download",
  link: "api",
  code: "terminal",
};

/** 分类名：旧数据里的 `code` 不再单独分类，一律按文本展示。 */
export function kindLabel(kind: ClipKind): string {
  return kind === "image" ? "图片" : kind === "files" ? "文件" : kind === "link" ? "链接" : "文本";
}

/** 相对时间：刚刚 / N 分钟前 / 今天 HH:MM / MM-DD。 */
export function timeLabel(at: number): string {
  const diff = Date.now() - at;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return `今天 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 列表行的摘要：图片给说明、文件给数量、文本压掉换行。 */
export function clipHint(record: ClipRecord): string {
  if (record.kind === "image") return `${record.content}  ·  已捕获截图`;
  if (record.kind === "files") return `${record.files?.length ?? 0} 个文件  ·  ${record.content}`;
  return record.content.replace(/\s+/g, " ");
}
