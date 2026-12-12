// 网速详情弹窗：点菜单栏的速率文字时贴在它下面弹出。
// 数据全部来自全局采样器（core/net-speed），与菜单栏文字同一份，不会互相抢差分状态。
//
// 格式化在 ./net-speed-popup/format，曲线在 ./net-speed-popup/Sparkline；本文件组合布局。
import { Text, View } from "nsh";
import { currentWindow } from "nsh/desktop";
import { netSpeed, netSpeedHistory } from "../core/net-speed";
import { prefs } from "../core/prefs";
import { TextButton } from "../ui/Controls";
import { Sparkline } from "./net-speed-popup/Sparkline";
import { formatRate, formatTotal } from "./net-speed-popup/format";

// 兼容既有导入路径：格式化函数原先直接从本文件导出。
export { formatRate, formatTotal } from "./net-speed-popup/format";

export function NetSpeedPopup() {
  const win = currentWindow();
  const sample = netSpeed;
  const history = netSpeedHistory;

  // 圆角交给窗口的原生 frame（见 appshell/net-speed-popup.tsx 的窗口配置），这里不再自画圆角：
  // 双层圆角会在系统圆角与内容圆角之间留出一圈底色，四角看起来还是方的。
  return (
    <View class="flex-1 flex-col gap-2 overflow-hidden bg-card p-4">
      <View class="flex-row items-center justify-between">
        <Text class="text-[12px] font-semibold text-foreground">网络速率</Text>
        <Text class="text-[10px] text-ink-3">每 {prefs().trayRefreshMs} ms</Text>
      </View>

      <View class="flex-row items-end gap-4">
        <View class="flex-1 gap-0.5">
          <Text class="text-[10px] text-ink-3">下行</Text>
          <Text class="text-[20px] font-semibold text-foreground">↓ {formatRate(sample().rx, true)}</Text>
        </View>
        <View class="flex-1 gap-0.5">
          <Text class="text-[10px] text-ink-3">上行</Text>
          <Text class="text-[20px] font-semibold text-foreground">↑ {formatRate(sample().tx, true)}</Text>
        </View>
      </View>

      <View class="gap-1 rounded-[6px] border border-border bg-background px-2 py-1.5">
        <Text class="text-[10px] text-ink-3">最近 60 次采样 · 下行</Text>
        <Sparkline values={history().map((point) => point.rx)} variant="down" />
        <Text class="text-[10px] text-ink-3">上行</Text>
        <Sparkline values={history().map((point) => point.tx)} variant="up" />
      </View>

      <View class="gap-0.5">
        <MetricRow label="本次开机累计接收" value={formatTotal(sample().totalRx)} />
        <MetricRow label="本次开机累计发送" value={formatTotal(sample().totalTx)} />
      </View>

      <View class="mt-1 flex-row justify-end gap-3">
        <TextButton label="关闭" tone="muted" onPress={() => win.close()} />
      </View>
    </View>
  );
}

/** 一条明细行：标签 + 数值。 */
function MetricRow(props: { label: string; value: string }) {
  return (
    <View class="flex-row items-baseline justify-between py-1">
      <Text class="text-[11px] text-ink-3">{props.label}</Text>
      <Text class="text-[12px] font-semibold text-foreground">{props.value}</Text>
    </View>
  );
}
