// 网速详情弹窗：点菜单栏的速率文字时贴在它下面弹出（不抢焦点之外的输入）。
// 数据全部来自全局采样器（core/net-speed），与菜单栏文字同一份，不会互相抢差分状态。
import { Canvas, Text, View, colorScheme } from "nsh";
import { currentWindow } from "nsh/desktop";
import { netSpeed, netSpeedHistory } from "../core/net-speed";
import { prefs } from "../core/prefs";
import { TextButton } from "../ui/Controls";

/** 速率格式化：菜单栏用短单位，弹窗里给一位小数。 */
export function formatRate(bytesPerSec: number, precise = false): string {
  if (bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) {
    return `${(bytesPerSec / 1024).toFixed(precise ? 1 : 0)} KB/s`;
  }
  return `${(bytesPerSec / 1024 / 1024).toFixed(precise ? 2 : 1)} MB/s`;
}

/** 累计流量：B → GB，保留两位。 */
export function formatTotal(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 一条速率的明细行：标签 + 数值 + 可选说明。 */
function Row(props: { label: string; value: string; hint?: string }) {
  return (
    <View class="flex-row items-baseline justify-between py-1">
      <Text class="text-[11px] text-ink-3">{props.label}</Text>
      <Text class="text-[12px] font-semibold text-foreground">{props.value}</Text>
    </View>
  );
}

/**
 * 迷你曲线：用 `<Canvas>` 把最近 60 次采样画成折线，高度按峰值归一。
 * 弃用「一排 View 竖条」——竖条在透明弹窗动态打开时会把高度算成满高、
 * 底部对齐失效，向上溢出遮挡标题；canvas 在一个 draw 里按 size 精确绘制，
 * 不存在 flex 对齐的时序问题。
 * @param color 曲线颜色（主色 / 次要色）；缺省时按明暗主题取。
 */
function Sparkline(props: { values: number[]; variant: "down" | "up" }) {
  const dark = colorScheme() === "dark";
  const color = props.variant === "down" ? (dark ? "#8BBDB4" : "#3E7C74") : (dark ? "#6F6B64" : "#8E8A83");
  return (
    <Canvas
      class="h-[46px] w-full"
      draw={(cx, size) => {
        const values = props.values;
        if (values.length < 2) return;
        const { width, height } = size;
        const peak = Math.max(1, ...values);
        const pad = 2;
        const stepX = (width - pad * 2) / (values.length - 1);
        cx.strokeStyle = color;
        cx.lineWidth = 1.5;
        cx.lineCap = "round";
        cx.lineJoin = "round";
        cx.beginPath();
        values.forEach((value, i) => {
          const x = pad + i * stepX;
          const y = height - pad - (value / peak) * (height - pad * 2);
          if (i === 0) cx.moveTo(x, y);
          else cx.lineTo(x, y);
        });
        cx.stroke();
      }}
    />
  );
}

export function NetSpeedPopup() {
  const win = currentWindow();
  const sample = netSpeed;
  const history = netSpeedHistory;

  // 圆角交给窗口的原生 frame（见 App.tsx 的 net-speed 窗口配置），这里不再自画圆角：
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
        <Row label="本次开机累计接收" value={formatTotal(sample().totalRx)} />
        <Row label="本次开机累计发送" value={formatTotal(sample().totalTx)} />
      </View>

      <View class="mt-1 flex-row justify-end gap-3">
        <TextButton label="关闭" tone="muted" onPress={() => win.close()} />
      </View>
    </View>
  );
}
