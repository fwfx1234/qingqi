// 应用入口：只负责主窗口的形态与挂载。
//
// 窗口为什么长这样（系统 frame + 真模糊、aboveDock、启动即隐藏）见下面逐个字段的注释；
// 启动流程、托盘、热键、Dock、退出等宿主行为在 src/host/appshell/。
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { AppShell } from "./src/host/appshell/AppShell";

mount(() => (
  <Window
    id="main"
    title="QingQi"
    // nsh 的 popup 就是「启动器 / 命令面板」窗口类别，落到 macOS 是 NSPanel；
    // 普通 NSWindow 即使声明了 workspaces="all"，在别的 App 全屏 Space 里也不稳。
    // 旧版 GPUI 启动器同样用 WindowKind::PopUp。
    kind="popup"
    // 保留系统 frame 才能拿到原生圆角 + 原生毛玻璃材质；标题栏隐藏、
    // 交通灯移到屏幕外，启动器就成了设计稿 03 那种无边框玻璃卡片。
    frame="default"
    titleBar={{ style: "hidden", height: 0, controlsOffset: { x: -1000, y: -1000 } }}
    transparent
    backdrop="window"
    shadow
    // 覆盖全屏 App：普通窗口只属于桌面 Space，热键唤起时会把用户带回桌面。
    // 层级必须用 floating（NSFloatingWindowLevel）：只有它配合 workspaces="all"
    // 的 FullScreenAuxiliary 才能跟随进别人的全屏 Space。aboveDock 落到
    // NSStatusWindowLevel（高于菜单栏），这类窗口 macOS 不会带进全屏 Space，
    // 热键唤起时会跳回主桌面 —— 这正是「无法在全屏唤出」的根因。
    level="floating"
    workspaces="all"
    activate
    focusable
    resizable
    closable={false}
    minimizable
    maximizable
    taskbar
    closeOnEscape={false}
    closeOnBlur={false}
    defaultSize={{ width: 820, height: 604 }}
    minSize={{ width: 640, height: 420 }}
    defaultPosition="center"
    // 类 uTools：启动后静默驻留菜单栏 / 托盘，不弹启动器。
    // 必须在首帧前 hide：nsh 的 hide() 会把 Waiting 状态标记为 Done 阻止首帧显示，
    // 晚了就会闪一下。更重要的是——窗口若启动即显示在桌面 Space，切到别人的
    // 全屏 Space 后 show() 一个「已显示」的窗口只是提到前面，不会重新进当前 Space，
    // 热键就像没反应。启动即隐藏，showLauncher 从隐藏态唤起，与剪贴板同一可靠路径。
    ref={(node) => node.hide()}
  >
    {AppShell}
  </Window>
));
