// 菜单栏网速项的详情弹窗：贴在速率项下方打开，失焦即关。
import { Window, displays } from "nsh/desktop";
import { Dock, MenuBar } from "qingqi-native";
import { NetSpeedPopup } from "../NetSpeedPopup";

/** 网速详情弹窗的宽度（点）：够放两行大字与曲线，又不至于挡住半个屏幕。 */
const NET_SPEED_POPUP_WIDTH = 380;

/** 打开 / 收起网速详情弹窗（贴在菜单栏速率项下方）。 */
export function toggleNetSpeedPopup(): void {
  const opened = Window.get("net-speed");
  if (opened) {
    opened.close();
    return;
  }
  const width = NET_SPEED_POPUP_WIDTH;
  const height = 330;
  let x: number | undefined;
  let y: number | undefined;
  try {
    const raw = MenuBar.bounds();
    if (raw) {
      const at = JSON.parse(raw) as { x: number; y: number; width: number; height: number };
      x = Math.round(at.x + at.width / 2 - width / 2);
      y = Math.round(at.y + at.height + 6);
    }
  } catch {
    // 拿不到菜单位置就让系统居中，弹窗内容不受影响。
  }
  if (x !== undefined && y !== undefined) {
    // 贴右边缘时把弹窗推回屏幕内，别让一半落在屏幕外。
    const display = displays().find((item) => item.bounds.origin.y === 0) ?? displays()[0];
    if (display) {
      const maxX = display.bounds.origin.x + display.bounds.size.width - width - 8;
      x = Math.max(display.bounds.origin.x + 8, Math.min(x, maxX));
    }
  }
  const popup = Window.open(() => <NetSpeedPopup />, {
    id: "net-speed",
    title: "网络速率",
    kind: "popup",
    // 对齐启动器：保留系统 frame 才有原生圆角。frame="none" 时窗口本身是矩形，
    // 只有内容 View 画圆角，圆角外会露出一圈直角背景 —— 就是截图里的尖角。
    frame: "default",
    titleBar: { style: "hidden", height: 0, controlsOffset: { x: -1000, y: -1000 } },
    transparent: true,
    // popover 材质自带一层不透明底，会把原生圆角外的四角填成直角；
    // 和启动器一样用 window 材质，圆角由系统裁切。
    backdrop: "window",
    shadow: true,
    level: "aboveDock",
    workspaces: "all",
    activate: true,
    focusable: true,
    resizable: false,
    closable: true,
    closeOnBlur: true,
    closeOnEscape: true,
    defaultSize: { width, height },
    ...(x !== undefined && y !== undefined ? { defaultPosition: { x, y } } : {}),
  });
  // 菜单栏 NSStatusItem 点击默认不激活 app，弹窗不会成为 key window，
  // closeOnBlur / focusChange 都依赖「曾经拿到 key」才会在失焦时触发 —— 于是点别处不关闭。
  // 打开后强制激活 App 并 focus 窗口，让它真正拿到键盘焦点，失焦关闭才生效。
  Dock.activate();
  popup.focus();
  popup.on("focusChange", ({ focused }) => {
    if (!focused) popup.close();
  });
}
