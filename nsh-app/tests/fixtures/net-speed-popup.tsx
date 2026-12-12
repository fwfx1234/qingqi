// 测试夹具：只把「网速详情」弹窗挂进一个独立窗口。
// 真机上它由菜单栏速率项的点击唤起（Rust `MenuBar.take_click`），
// 那条路径要在原生菜单栏上点鼠标，自动化跑不了，所以这里单独挂一次，
// 至少保证窗口能起、内容能渲染、不抛异常。
// App.tsx 不 import 本文件，不会进应用包。
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { NetSpeedPopup } from "../../src/host/NetSpeedPopup";

mount(() => (
  <Window
    id="net-speed"
    title="网络速率"
    frame="none"
    transparent
    level="aboveDock"
    workspaces="all"
    defaultSize={{ width: 380, height: 330 }}
  >
    <NetSpeedPopup />
  </Window>
));
