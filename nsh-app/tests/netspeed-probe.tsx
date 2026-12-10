// 网速弹窗渲染探针：直接挂 NetSpeedPopup 的同一套结构（历史数据用假值填满），
// 用来定位曲线/圆角问题。用法：`open("./tests/netspeed-probe.tsx")` 后截图。
import { Text, View, mount } from "nsh";
import { Window } from "nsh/desktop";
import { formatRate, formatTotal } from "../src/host/NetSpeedPopup";

const HISTORY = Array.from({ length: 30 }, (_, i) => ({
  rx: 120_000 + Math.sin(i / 3) * 60_000 + i * 2000,
  tx: 30_000 + Math.cos(i / 4) * 12_000,
}));

function Sparkline(props: { values: number[]; class?: string }) {
  const peak = Math.max(1, ...props.values);
  return (
    <View class="h-[46px] flex-row items-end gap-[2px]">
      {props.values.map((value) => (
        <View
          class={props.class ?? "bg-primary"}
          style={{ width: 3, height: Math.max(1, Math.round((value / peak) * 44)), borderRadius: 1 }}
        />
      ))}
    </View>
  );
}

function Row(props: { label: string; value: string }) {
  return (
    <View class="flex-row items-baseline justify-between py-1">
      <Text class="text-[11px] text-ink-3">{props.label}</Text>
      <Text class="text-[12px] font-semibold text-foreground">{props.value}</Text>
    </View>
  );
}

function Popup() {
  return (
    <View class="flex-1 flex-col gap-2 rounded-(--radius-panel) border border-border bg-card p-4">
      <View class="flex-row items-center justify-between">
        <Text class="text-[12px] font-semibold text-foreground">网络速率</Text>
        <Text class="text-[10px] text-ink-3">每 1000 ms</Text>
      </View>
      <View class="flex-row items-end gap-4">
        <View class="flex-1 gap-0.5">
          <Text class="text-[10px] text-ink-3">下行</Text>
          <Text class="text-[20px] font-semibold text-foreground">↓ {formatRate(123456, true)}</Text>
        </View>
        <View class="flex-1 gap-0.5">
          <Text class="text-[10px] text-ink-3">上行</Text>
          <Text class="text-[20px] font-semibold text-foreground">↑ {formatRate(36000, true)}</Text>
        </View>
      </View>
      <View class="gap-1 rounded-(--radius-control) border border-border bg-background px-2 py-1.5">
        <Text class="text-[10px] text-ink-3">最近 60 次采样 · 下行</Text>
        <Sparkline values={HISTORY.map((point) => point.rx)} />
        <Text class="text-[10px] text-ink-3">上行</Text>
        <Sparkline values={HISTORY.map((point) => point.tx)} class="bg-ink-3" />
      </View>
      <View class="gap-0.5">
        <Row label="本次开机累计接收" value={formatTotal(3_340_000_000)} />
        <Row label="本次开机累计发送" value={formatTotal(2_810_000_000)} />
      </View>
    </View>
  );
}

mount(() => (
  <Window
    id="main"
    title="网速探针"
    kind="popup"
    frame="none"
    transparent
    backdrop="popover"
    shadow
    level="aboveDock"
    resizable={false}
    closeOnEscape={false}
    defaultSize={{ width: 380, height: 330 }}
    defaultPosition="center"
  >
    <Popup />
  </Window>
));
