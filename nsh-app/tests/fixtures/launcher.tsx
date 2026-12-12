// 测试夹具：只挂启动器主视图（含启动流程），验证列表 / 键盘 / 鼠标滚动行为。
// App.tsx 不 import 本文件，不会进应用包。
import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { AppShell } from "../../src/host/appshell/AppShell";

mount(() => (
  <Window id="launcher" title="启动器" defaultSize={{ width: 820, height: 604 }}>
    <AppShell />
  </Window>
));
