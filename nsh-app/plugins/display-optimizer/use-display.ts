// 外接屏优化的状态机：真实 CoreGraphics 模式表（`qingqi.engines.display`）与
// 15 秒未确认自动回滚。这里只管数据与动作，纯展示函数在 ./format，视图在 ./view。
import { effect, signal } from "nsh";
import { platform } from "nsh";
import type { DisplayMode, DisplayScreen, PluginContext, Qingqi } from "../../src/sdk/types";
import { REVERT_SECS, withSystemNames } from "./format";

/** 外接屏优化模型：在 `DisplayOptimizer` 渲染期调用一次（signal / effect 落在当前作用域）。 */
export function useDisplay(ctx: PluginContext) {
  const qingqi: Qingqi = ctx.qingqi;

  const screens = signal<DisplayScreen[]>([]);
  const screenId = signal("");
  const modes = signal<DisplayMode[]>([]);
  const modeId = signal("");
  const notice = signal("");
  const busy = signal(false);
  const showHidpi = signal(true);
  /** 回滚倒计时：null 表示没有待确认的切换。 */
  const revertIn = signal<number | null>(null);
  const revertMode = signal("");

  const currentScreen = (): DisplayScreen | undefined =>
    screens().find((s) => s.id === screenId()) ?? screens()[0];
  const currentMode = (): DisplayMode | undefined => modes().find((m) => m.current);
  const visibleModes = (): DisplayMode[] => {
    const all = modes();
    return showHidpi() ? all : all.filter((m) => !m.hidpi || m.current);
  };
  const hidpiCount = () => modes().filter((m) => m.hidpi).length;
  const selectedMode = (): DisplayMode | undefined => modes().find((m) => m.id === modeId());

  /** 读一遍真实数据；`keep` 是希望保留的屏 id（挂载时为空，别在 effect 里读信号）。
   *  只收外接屏：内置屏的分辨率归系统设置管，这个插件不碰。 */
  const load = async (keep: string) => {
    const list = withSystemNames(await qingqi.engines.display.screens()).filter((s) => !s.builtin);
    screens.set(list);
    const target = keep && list.some((s) => s.id === keep) ? keep : (list[0]?.id ?? "");
    screenId.set(target);
    const next = target ? await qingqi.engines.display.list(target) : [];
    modes.set(next);
    const current = next.find((m) => m.current);
    modeId.set(current?.id ?? next[0]?.id ?? "");
  };

  // 倒计时用一条自走的定时器链，不用 effect，免得读写同一个信号成环
  let countdown: ReturnType<typeof setTimeout> | null = null;
  const stopCountdown = () => {
    if (countdown) clearTimeout(countdown);
    countdown = null;
  };
  const startCountdown = (secs: number, before: string) => {
    stopCountdown();
    revertIn.set(secs);
    const tick = () => {
      const left = revertIn();
      if (left === null) return;
      if (left <= 1) {
        revertIn.set(null);
        countdown = null;
        notice.set(`已自动恢复为 ${before}`);
        // 直接刷新，不经过 reload：计时器已归零，再走一遍清理没有意义。
        load(screenId());
        return;
      }
      revertIn.set(left - 1);
      countdown = setTimeout(tick, 1000);
    };
    countdown = setTimeout(tick, 1000);
  };

  /** 刷新模式表但保持倒计时不变：apply 成功后的内部刷新走这里。 */
  const refresh = () => load(screenId());

  /** 用户点「重新检测」：先停掉旧倒计时，避免定时器在刷新后继续改写界面状态。 */
  const reload = () => {
    stopCountdown();
    revertIn.set(null);
    refresh();
  };

  // 组件卸载时清理定时器：链式 setTimeout 不在 effect 的依赖管理内，
  // 不清理会在窗口关闭后继续跑，写入已销毁的 signal 并触发引擎刷新。
  effect(() => () => stopCountdown());

  // 挂载时读一次真实数据
  const loaded = signal(false);
  effect(() => {
    if (loaded()) return;
    loaded.set(true);
    void load("").catch((error) => notice.set(`检测失败：${String(error)}`));
  });

  // 右上角：屏幕数量与系统版本（设计稿同款）
  effect(() => {
    const count = screens().length;
    qingqi.window.setStatus(`${count} 块屏幕  ·  ${platform.os} ${platform.version}`);
    return () => qingqi.window.setStatus("");
  });

  const selectScreen = async (id: string) => {
    screenId.set(id);
    const next = await qingqi.engines.display.list(id);
    modes.set(next);
    const current = next.find((m) => m.current);
    modeId.set(current?.id ?? next[0]?.id ?? "");
    notice.set("");
  };

  const apply = async () => {
    if (currentScreen()?.builtin) {
      notice.set("内置屏不支持在这里切换分辨率");
      return;
    }
    const mode = modes().find((m) => m.id === modeId());
    if (!mode) {
      notice.set("先选一个显示模式");
      return;
    }
    if (mode.current) {
      notice.set("这台屏已经在用这个模式");
      return;
    }
    busy.set(true);
    try {
      const before = currentMode()?.label ?? "原模式";
      const result = await qingqi.engines.display.apply(mode.id, REVERT_SECS);
      revertMode.set(before);
      notice.set(`已切换到 ${mode.label}`);
      // 用 refresh 而不是 reload：reload 会清掉刚启动的倒计时，这里只需要刷新模式表。
      refresh();
      startCountdown(result.revertInSecs, before);
    } catch (err) {
      notice.set(`切换失败：${(err as Error)?.message ?? err}`);
    } finally {
      busy.set(false);
    }
  };

  const confirm = async () => {
    await qingqi.engines.display.confirm();
    stopCountdown();
    revertIn.set(null);
    notice.set("已保留当前模式，不再自动恢复");
    refresh();
  };

  const restoreNow = async () => {
    await qingqi.engines.display.restore();
    stopCountdown();
    revertIn.set(null);
    notice.set("已恢复切换前的模式");
    refresh();
  };

  const restoreDefault = () => {
    // 系统默认 = 这台屏的非 HiDPI 原生档
    const native = modes().find((m) => !m.hidpi && m.current) ?? modes().find((m) => !m.hidpi);
    if (!native) {
      notice.set("没有可用的原生模式");
      return;
    }
    if (native.current) {
      notice.set("当前已经是系统默认模式");
      return;
    }
    modeId.set(native.id);
    apply();
  };

  return {
    screens, screenId, modes, modeId,
    notice, busy, showHidpi, revertIn, revertMode,
    currentScreen, currentMode, visibleModes, hidpiCount, selectedMode,
    reload, selectScreen, apply, confirm, restoreNow, restoreDefault,
  };
}

/** 模型类型：视图与面板按需接收。 */
export type DisplayModel = ReturnType<typeof useDisplay>;
