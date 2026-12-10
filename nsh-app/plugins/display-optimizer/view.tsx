// 外接屏优化：真实的 CoreGraphics 模式表（`qingqi.engines.display`）+ 15 秒未确认自动回滚。
// 布局照设计稿 17：左列显示器、右侧模式表与 HiDPI 开关、底部回滚横幅。
import { Scroll, Text, View, effect, signal } from "nsh";
import { platform } from "nsh";
import { displays } from "nsh/desktop";
import type { DisplayMode, DisplayScreen, PluginContext, Qingqi } from "../../src/sdk/types";
import { StatusBar, TextButton, Toggle } from "../../src/ui/Controls";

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

export function DisplayOptimizer(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;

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

  const visibleModes = (): DisplayMode[] => {
    const all = modes();
    return showHidpi() ? all : all.filter((m) => !m.hidpi || m.current);
  };

  /** 读一遍真实数据；`keep` 是希望保留的屏 id（挂载时为空，别在 effect 里读信号）。
   *  只收外接屏：内置屏的分辨率归系统设置管，这个插件不碰。 */
  const load = (keep: string) => {
    const list = withSystemNames(qingqi.engines.display.screens()).filter((s) => !s.builtin);
    screens.set(list);
    const target = keep && list.some((s) => s.id === keep) ? keep : (list[0]?.id ?? "");
    screenId.set(target);
    const next = target ? qingqi.engines.display.list(target) : [];
    modes.set(next);
    const current = next.find((m) => m.current);
    modeId.set(current?.id ?? next[0]?.id ?? "");
  };

  const reload = () => load(screenId());

  // 挂载时读一次真实数据
  const loaded = signal(false);
  effect(() => {
    if (loaded()) return;
    loaded.set(true);
    load("");
  });

  // 右上角：屏幕数量与系统版本（设计稿同款）
  effect(() => {
    const count = screens().length;
    qingqi.window.setStatus(`${count} 块屏幕  ·  ${platform.os} ${platform.version}`);
    return () => qingqi.window.setStatus("");
  });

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
        reload();
        return;
      }
      revertIn.set(left - 1);
      countdown = setTimeout(tick, 1000);
    };
    countdown = setTimeout(tick, 1000);
  };

  const selectScreen = (id: string) => {
    screenId.set(id);
    const next = qingqi.engines.display.list(id);
    modes.set(next);
    const current = next.find((m) => m.current);
    modeId.set(current?.id ?? next[0]?.id ?? "");
    notice.set("");
  };

  const apply = () => {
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
      const before = modes().find((m) => m.current)?.label ?? "原模式";
      const result = qingqi.engines.display.apply(mode.id, REVERT_SECS);
      revertMode.set(before);
      startCountdown(result.revertInSecs, before);
      notice.set(`已切换到 ${mode.label}`);
      reload();
    } catch (err) {
      notice.set(`切换失败：${(err as Error)?.message ?? err}`);
    } finally {
      busy.set(false);
    }
  };

  const confirm = () => {
    qingqi.engines.display.confirm();
    stopCountdown();
    revertIn.set(null);
    notice.set("已保留当前模式，不再自动恢复");
    reload();
  };

  const restoreNow = () => {
    qingqi.engines.display.restore();
    stopCountdown();
    revertIn.set(null);
    notice.set("已恢复切换前的模式");
    reload();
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

  const hidpiCount = () => modes().filter((m) => m.hidpi).length;

  const selectedMode = (): DisplayMode | undefined => modes().find((m) => m.id === modeId());

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row">
        {/* 左列：显示器 */}
        <View class="w-[30%] flex-col border-r border-border px-4 pt-4">
          <Text class="mb-2 text-[11px] text-ink-3">外接显示器</Text>
          <View class="flex-1">
            <Each of={screens()} key={(s) => s.id}>
              {(s) => (
                <View
                  testID={`screen-${s().id}`}
                  class="mb-2 rounded-(--radius-card) border px-3 py-2.5"
                  classList={{
                    "border-primary bg-accent": screenId() === s().id,
                    "border-border bg-transparent": screenId() !== s().id,
                  }}
                  onPress={() => selectScreen(s().id)}
                >
                  <Text class="text-[11px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
                    {s().name}
                  </Text>
                  <Text class="mt-0.5 text-[10px] text-ink-3" style={{ numberOfLines: 1 }}>
                    {screenSubtitle(s())}
                  </Text>
                </View>
              )}
            </Each>
            <If when={screens().length === 0}>
              <Text class="text-[10px] leading-4 text-ink-3">
                未检测到外接显示器。内置屏的分辨率请在系统设置的「显示器」里调整。
              </Text>
            </If>
          </View>
          <Text class="pb-4 text-[10px] text-ink-3">
            {revertIn() === null ? "切换后 15 秒内未确认将自动恢复原模式" : "正在等待确认，别关这个窗口"}
          </Text>
        </View>

        {/* 右侧：模式表 */}
        <View class="flex-1 flex-col overflow-hidden px-6 pt-4">
          <View class="flex-row items-center">
            <Text class="flex-1 text-[12px] font-semibold text-foreground">显示模式</Text>
            <Text class="text-[10.5px] text-ink-3">
              {modes().find((m) => m.current)?.label
                ? `当前 ${modes().find((m) => m.current)!.label}`
                : "系统未报告当前模式"}
            </Text>
          </View>

          <Scroll class="mt-2 max-h-[208px] flex-1">
            <Each of={visibleModes()} key={(m) => m.id}>
              {(m) => (
                <View
                  testID={`mode-${m().id}`}
                  class="mb-1 flex-row items-center rounded-(--radius-control) px-3 py-2"
                  classList={{
                    "bg-accent": modeId() === m().id,
                    "bg-transparent": modeId() !== m().id,
                  }}
                  onPress={() => modeId.set(m().id)}
                >
                  <Text class="flex-1 text-[11px] text-foreground">{m().label}</Text>
                  <Text
                    class="text-[10px]"
                    classList={{
                      "text-primary": modeId() === m().id || m().current,
                      "text-ink-3": modeId() !== m().id && !m().current,
                    }}
                  >
                    {modeBadge(m(), screenId())}
                  </Text>
                </View>
              )}
            </Each>
            <If when={modes().length === 0}>
              <Text class="mt-2 text-[10.5px] text-ink-3">
                {screens().length === 0
                  ? "接上外接显示器后，这里会列出它的可用模式"
                  : "没有读到模式表：这台显示器可能不允许程序切换分辨率"}
              </Text>
            </If>
          </Scroll>

          <View class="mt-1 flex-row items-center">
            <View class="flex-1">
              <Text class="text-[11px] text-foreground">HiDPI 高分辨率模式</Text>
              <Text class="mt-0.5 text-[10px] text-ink-3">
                {hidpiCount() > 0
                  ? `本屏提供 ${hidpiCount()} 个 HiDPI 档，装上以后在系统设置里也能选到`
                  : "安装后需重启 Mac 才能在系统设置里选到 HiDPI 模式"}
              </Text>
            </View>
            <Toggle
              checked={showHidpi()}
              onChange={(next) => showHidpi.set(next)}
              label="HiDPI 高分辨率模式"
            />
          </View>

          <View class="mt-3 flex-row items-center gap-4 pb-4">
            <Confirm
              label={busy() ? "切换中…" : "应用所选模式"}
              disabled={busy() || !selectedMode() || selectedMode()?.current === true}
              onPress={apply}
            />
            <TextButton label="恢复系统默认" tone="muted" onPress={restoreDefault} />
            <TextButton label="重新检测" tone="muted" onPress={reload} />
          </View>
        </View>
      </View>

      {/* 底部：回滚横幅（有切换动作时才出现） */}
      <If when={revertIn() !== null}>
        <View class="flex-row items-center gap-3 border-t border-border bg-accent px-4 py-2.5">
          <View class="h-1.5 w-1.5 rounded-full bg-primary" />
          <Text class="flex-1 text-[11px] text-foreground">
            显示模式已切换，{revertIn()} 秒后未确认将自动恢复
          </Text>
          <Confirm label="保留" onPress={confirm} />
          <TextButton label="立即恢复" tone="muted" onPress={restoreNow} />
        </View>
      </If>

      <StatusBar
        left={notice() || "选择显示器后可查看与切换模式"}
        right={
          screens().length > 0
            ? `${modes().length} 个模式  ·  ${hidpiCount()} 个 HiDPI`
            : "未检测到外接显示器"
        }
      />
    </View>
  );
}

/** 主按钮：实心青瓷底（设计稿的「应用所选模式」「保留」）。 */
function Confirm(props: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <View
      class="rounded-(--radius-control) px-3 py-1.5"
      classList={{ "bg-primary": !props.disabled, "bg-muted": props.disabled ?? false }}
      onPress={() => {
        if (!props.disabled) props.onPress();
      }}
      accessibilityState={{ disabled: props.disabled ?? false }}
    >
      <Text
        class="text-[11px] font-medium"
        classList={{ "text-primary-foreground": !props.disabled, "text-ink-3": props.disabled ?? false }}
      >
        {props.label}
      </Text>
    </View>
  );
}
