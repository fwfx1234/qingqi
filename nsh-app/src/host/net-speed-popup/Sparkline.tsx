// 网速曲线：用 Canvas 把最近 60 次采样画成折线，高度按峰值归一。
//
// 弃用「一排 View 竖条」——竖条在透明弹窗动态打开时会把高度算成满高、
// 底部对齐失效，向上溢出遮挡标题；canvas 在一个 draw 里按 size 精确绘制。
import { Canvas, colorScheme } from "nsh";

/** 迷你曲线。 */
export function Sparkline(props: { values: number[]; variant: "down" | "up" }) {
  const dark = colorScheme() === "dark";
  const color =
    props.variant === "down" ? (dark ? "#8BBDB4" : "#3E7C74") : (dark ? "#6F6B64" : "#8E8A83");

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
        values.forEach((value, index) => {
          const x = pad + index * stepX;
          const y = height - pad - (value / peak) * (height - pad * 2);
          if (index === 0) cx.moveTo(x, y);
          else cx.lineTo(x, y);
        });
        cx.stroke();
      }}
    />
  );
}
