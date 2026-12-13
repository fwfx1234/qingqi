// 抓包模型门面：把代理、记录、规则三个关注点组合成视图可直接消费的扁平对象。
//
//   use-capture-proxy    本地代理启停 / 系统代理接管 / 端口与错误
//   use-capture-entries  请求列表 / 筛选 / 布局 / 选中 / 导出
//   use-capture-rules    断点 / 改写 / Mock / 屏蔽 / 弱网
//   use-capture-replay   选中请求的重放
//
// 轮询与跨域动作（启停后刷新记录）留在这里，子模型不互相依赖。
import { effect, signal } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { useCaptureEntries } from "./use-capture-entries";
import { useCaptureProxy } from "./use-capture-proxy";
import { useCaptureReplay } from "./use-capture-replay";
import { useCaptureRules } from "./use-capture-rules";

export type { RuleTab } from "./use-capture-rules";

/** 抓包模型：在 `HttpCapture` 渲染期调用一次（signal / effect 落在当前作用域）。 */
export function useCapture(ctx: PluginContext) {
  const qingqi = ctx.qingqi;
  // 三个子模型的提示共用同一条底部状态栏。
  const notice = signal("");
  const proxy = useCaptureProxy(qingqi, notice);
  const entries = useCaptureEntries(qingqi, notice);
  const rules = useCaptureRules(qingqi, notice);
  const replayModel = useCaptureReplay(qingqi, notice, entries.current);

  /** 一次刷新：代理状态 → 记录列表 → 挂起队列 / 规则（面板打开时）。 */
  const refresh = async () => {
    try {
      proxy.applyStatus(await qingqi.engines.capture.status());
      await entries.refresh();
      await rules.sync();
      replayModel.syncDraft();
    } catch (error) {
      proxy.proxyError.set(`抓包模块不可用：${String(error)}`);
    }
  };

  // 端口 / 系统代理偏好存插件自己的 store；800ms 轮询保持抓包列表实时。
  effect(() => {
    void (async () => {
      await proxy.loadSettings();
      // 先恢复规则到引擎，再做第一次刷新，避免首屏规则数为 0。
      await rules.restoreRules();
      await refresh();
    })();
    const timer = setInterval(() => void refresh(), 800);
    return () => clearInterval(timer);
  });

  /** 启停之后要立刻刷新记录；其余动作仍由各子模型自己维护状态。 */
  const toggleRecording = async () => {
    await proxy.toggleRecording();
    await refresh();
  };

  return {
    notice,
    ...proxy,
    ...entries,
    ...rules,
    ...replayModel,
    toggleRecording,
  };
}

/** 模型类型：视图组件按需接收。 */
export type CaptureModel = ReturnType<typeof useCapture>;
