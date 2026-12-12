// 执行错误态的渲染探针：Launcher 与 failures 在同一个 bundle 里，
// 这样信号是共享的（测试文件与 App.tsx 各自打包时模块实例不共享，无法直接注入）。
//
// 用法：`nsh test tests/regression/Migration.test.tsx` 里 `open("../fixtures/error-probe.tsx")`。
import { View, mount } from "nsh";
import { Window } from "nsh/desktop";
import { Launcher } from "../../src/host/Launcher";
import { clearExecutionFailure, reportExecutionFailure } from "../../src/core/failures";

// 重试动作清掉错误条：与真实 `invoke` 成功后的行为一致，测试按「界面变化」判断。
reportExecutionFailure("HTTP 抓包", new Error("代理端口 8899 已被占用，无法启动"), () => {
  clearExecutionFailure();
});

function Probe() {
  return (
    <View class="flex-1 flex-col bg-background">
      <Launcher />
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="错误态探针"
    frame="default"
    titleBar={{ style: "hidden", height: 0, controlsOffset: { x: -1000, y: -1000 } }}
    transparent
    backdrop="window"
    shadow
    level="normal"
    resizable
    closable={false}
    closeOnEscape={false}
    defaultSize={{ width: 900, height: 640 }}
    defaultPosition="center"
  >
    <Probe />
  </Window>
));
