// 外接屏优化的纯展示函数与常量：不碰 signal / 定时器，视图与模型共用，便于单测。
import { displays } from "nsh/desktop";
import type { DisplayMode, DisplayScreen } from "../../src/sdk/types";

/** 回滚倒计时秒数（设计稿横幅上是 14 秒起跳，总时长 15 秒）。 */
export const REVERT_SECS = 15;

/** 模式右侧的短标签：当前这台屏正在用的写「使用中」，HiDPI 档写「已安装」，其余写倍数。 */
export function modeBadge(mode: DisplayMode, selectedScreenId: string): string {
  if (mode.current) return "使用中";
  if (mode.hidpi) return "已安装";
  return `${mode.scale.toFixed(1)}x`;
}

/** 显示器标题下的副标题：像素尺寸 · 刷新率 · 是否 HiDPI。 */
export function screenSubtitle(screen: DisplayScreen): string {
  const parts = [`${screen.width} × ${screen.height}`];
  if (screen.hz > 1) parts.push(`${Math.round(screen.hz)} Hz`);
  else if (screen.builtin) parts.push("主屏");
  parts.push(screen.scale >= 1.5 ? "HiDPI" : `${screen.scale.toFixed(1)}x`);
  return parts.join("  ·  ");
}

/** CoreGraphics 只给得到厂商与型号，名字借系统报告的那份（`displays()`）。 */
export function withSystemNames(list: DisplayScreen[]): DisplayScreen[] {
  const named = displays();
  return list.map((screen) => {
    if (screen.name && !screen.name.startsWith("外接显示器 ")) return screen;
    const match = named.find(
      (d) => d.bounds.size.width === screen.pointWidth && d.bounds.size.height === screen.pointHeight,
    );
    return match?.name ? { ...screen, name: match.name } : screen;
  });
}
