// 网速弹窗真实路径探针：走 App.tsx 里 toggleNetSpeedPopup 的同一套 Window.open 参数，
// 只是位置固定（不依赖菜单栏坐标），用来复现曲线溢出问题。
import { View, effect, mount } from "nsh";
import { Window } from "nsh/desktop";
import { ensureNetSpeedSampler, netSpeedHistory } from "../src/core/net-speed";
import { NetSpeedPopup } from "../src/host/NetSpeedPopup";

function openPopup() {
  Window.open(() => <NetSpeedPopup />, {
    id: "net-speed",
    title: "网络速率",
    kind: "popup",
    frame: "none",
    transparent: true,
    backdrop: "popover",
    shadow: true,
    level: "aboveDock",
    workspaces: "all",
    activate: true,
    focusable: true,
    resizable: false,
    closable: true,
    closeOnBlur: true,
    closeOnEscape: true,
    defaultSize: { width: 380, height: 330 },
    defaultPosition: { x: 200, y: 200 },
  });
  console.log("[probe] opened, history=", netSpeedHistory().length);
}

function Boot() {
  effect(() => {
    ensureNetSpeedSampler(1000);
    setTimeout(openPopup, 500);
    console.log("[probe] boot");
  });
  return <View class="flex-1 bg-background" />;
}

mount(() => (
  <Window id="main" title="宿主" defaultSize={{ width: 500, height: 300 }} defaultPosition={{ x: 200, y: 560 }}>
    <Boot />
  </Window>
));
