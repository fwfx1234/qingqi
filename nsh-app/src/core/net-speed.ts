// 全局唯一的网络速率采样器。
// 菜单栏托盘与托盘设置页共用同一份采样结果：Rust 侧 Net.sample() 用进程级静态
// 状态做两次采样差分，若有多个消费者各自开定时器，交替调用会把间隔切碎，
// 速率就会在 0 与实测值之间来回跳（表现为菜单栏文字一闪一闪）。
// 这里只保留一个定时器，读一次、写一处，再对瞬时速率做指数平滑。
import { signal } from "nsh";
import { Window } from "nsh/desktop";
import { Net } from "qingqi-native";

/** 一次采样对外暴露的全部数据。 */
export interface NetSpeedState {
  /** 下行速率（字节/秒，已平滑）。 */
  rx: number;
  /** 上行速率（字节/秒，已平滑）。 */
  tx: number;
  /** 累计接收字节数。 */
  totalRx: number;
  /** 累计发送字节数。 */
  totalTx: number;
  /** 活跃网络接口数。 */
  interfaces: number;
}

/** 全局采样结果；在 effect / render 中读取即可自动跟随更新。 */
export const netSpeed = signal<NetSpeedState>({
  rx: 0,
  tx: 0,
  totalRx: 0,
  totalTx: 0,
  interfaces: 0,
});

/** 平滑权重：新样本占 45%，避免瞬时抖动直接反映到菜单栏文字上。 */
const ALPHA = 0.45;

/** 详情弹窗的迷你曲线：最近 60 次采样（下行、上行）。 */
export const netSpeedHistory = signal<{ rx: number; tx: number }[]>([]);
/** 曲线保留的采样点数。 */
const HISTORY_LEN = 60;

let timer: ReturnType<typeof setInterval> | null = null;
let intervalMs = 0;

function blend(previous: number, next: number): number {
  if (previous === 0) return next;
  return Math.round(previous * (1 - ALPHA) + next * ALPHA);
}

function tick(): void {
  try {
    const s = Net.sample();
    const prev = netSpeed();
    const next = {
      rx: blend(prev.rx, s.rxPerSec),
      tx: blend(prev.tx, s.txPerSec),
      totalRx: s.totalRx,
      totalTx: s.totalTx,
      interfaces: s.interfaces,
    };
    netSpeed.set(next);
    // 曲线只有弹窗打开时有人看：没开就别每秒重建一次 60 项数组。
    if (Window.get("net-speed")) {
      netSpeedHistory.update((list) => [...list, { rx: next.rx, tx: next.tx }].slice(-HISTORY_LEN));
    }
  } catch {
    // 采样失败保持上一次的值，不把菜单栏文字清空。
  }
}

/**
 * 确保采样器按给定间隔运行（幂等）。
 * 间隔变化时重建定时器；重复调用不会新增定时器，避免多消费者叠加采样。
 */
export function ensureNetSpeedSampler(ms: number): void {
  const next = Math.max(500, ms);
  if (timer && intervalMs === next) return;
  if (timer) clearInterval(timer);
  intervalMs = next;
  timer = setInterval(tick, next);
  tick();
}

/** 应用退出时停止采样，释放定时器。 */
export function stopNetSpeedSampler(): void {
  if (timer) clearInterval(timer);
  timer = null;
  intervalMs = 0;
}
