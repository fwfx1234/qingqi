// 显示引擎：CoreGraphics 模式表折叠、应用切换与逐屏回滚计时。
// 真正的模式查询与切换在 Rust `Display`，本模块负责展示态与 15 秒确认回滚策略。
import { Display } from "qingqi-native";
import type { DisplayMode, DisplayScreen } from "../../sdk/types";
import { emit } from "./events";

/** 原生层给的显示器与模式（字段名与 `qingqi-native` 的 d.ts 一致）。 */
type NativeScreen = {
  id: number;
  name: string;
  builtin: boolean;
  width: number;
  height: number;
  pointWidth: number;
  pointHeight: number;
  scale: number;
  hz: number;
};

type NativeMode = {
  index: number;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  hz: number;
  hidpi: boolean;
  current: boolean;
};

/** 面板点尺寸与像素尺寸之比，用来定 HiDPI 档位。 */
function scaleOf(mode: NativeMode): number {
  return mode.width > 0 ? mode.pixelWidth / mode.width : 1;
}

/** 把 CoreGraphics 的模式表压成「一行一个有效分辨率」：
 *  同一像素尺寸只留刷新率最高的那条，HiDPI 与 1x 分开成两条。 */
function foldModes(screenId: number, raw: NativeMode[]): DisplayMode[] {
  const seen = new Map<string, { mode: NativeMode; hz: number }>();
  for (const mode of raw) {
    const key = `${mode.pixelWidth}x${mode.pixelHeight}:${mode.hidpi ? "hidpi" : "1x"}`;
    const entry = seen.get(key);
    if (!entry) {
      seen.set(key, { mode, hz: mode.hz });
      continue;
    }
    // 当前模式优先，其次刷新率高的
    if (mode.current && !entry.mode.current) seen.set(key, { mode, hz: mode.hz });
    else if (mode.current === entry.mode.current && mode.hz > entry.hz) seen.set(key, { mode, hz: mode.hz });
  }
  const out: DisplayMode[] = [];
  for (const { mode } of seen.values()) {
    const hz = mode.hz > 1 ? `  ·  ${Math.round(mode.hz)} Hz` : "";
    out.push({
      id: `${screenId}:${mode.index}`,
      label: `${mode.pixelWidth} × ${mode.pixelHeight}${mode.hidpi ? "  ·  HiDPI" : hz}`,
      width: mode.pixelWidth,
      height: mode.pixelHeight,
      scale: scaleOf(mode),
      hidpi: mode.hidpi,
      current: mode.current,
      hz: mode.hz,
    });
  }
  // 大的在前，HiDPI 排在 1x 之前
  out.sort((a, b) => b.width * b.height - a.width * b.height || Number(b.hidpi) - Number(a.hidpi));
  return out;
}

let displaySnapshot: { id: string; at: number } | null = null;
/** 每台屏各自持有一次待确认切换的回滚计时与快照，互不覆盖。 */
const reverts = new Map<string, { timer: ReturnType<typeof setTimeout>; snapshotId: string }>();
/** 记住每台屏的当前模式 id，回滚时用。 */
const currentModeIds = new Map<string, string>();

function screens(): DisplayScreen[] {
  try {
    const raw = JSON.parse(Display.list()) as NativeScreen[];
    return Array.isArray(raw) ? raw.map((s) => ({ ...s, id: String(s.id) })) : [];
  } catch {
    return [];
  }
}

function modesOf(screenId: string): DisplayMode[] {
  const numeric = Number(screenId);
  if (!Number.isFinite(numeric)) return [];
  try {
    const raw = JSON.parse(Display.modes(numeric)) as NativeMode[];
    if (!Array.isArray(raw)) return [];
    const folded = foldModes(numeric, raw);
    const current = folded.find((m) => m.current);
    if (current) currentModeIds.set(screenId, current.id);
    return folded;
  } catch {
    return [];
  }
}

export const displayEngine = {
  screens,
  list(screenId?: string): DisplayMode[] {
    const target = screenId ?? currentModeIds.keys().next().value ?? screens()[0]?.id;
    return target ? modesOf(target) : [];
  },
  snapshot(): { id: string; at: number } {
    if (!displaySnapshot) {
      const first = screens()[0]?.id;
      const current = first ? currentModeIds.get(first) ?? "" : "";
      displaySnapshot = { id: current, at: Date.now() };
    }
    return displaySnapshot;
  },
  apply(modeId: string, revertInSecs = 15): { revertInSecs: number } {
    const [rawId, rawIndex] = modeId.split(":");
    const screenId = Number(rawId);
    const index = Number(rawIndex);
    if (!Number.isFinite(screenId) || !Number.isFinite(index)) {
      throw Object.assign(new Error(`无法识别的显示模式：${modeId}`), { code: "E_MODE" });
    }
    const before = currentModeIds.get(String(screenId)) ?? "";
    const result = Display.setMode(screenId, index);
    if (!result.ok) {
      throw Object.assign(new Error(result.error || "切换失败"), { code: "E_DISPLAY" });
    }
    displaySnapshot = { id: before, at: Date.now() };
    currentModeIds.set(String(screenId), modeId);
    // 同一台屏再次切换时取消它自己的旧回滚，其他屏的回滚不受影响。
    const previous = reverts.get(String(screenId));
    if (previous) clearTimeout(previous.timer);
    const timer = setTimeout(() => {
      reverts.delete(String(screenId));
      if (before) {
        const [sid, idx] = before.split(":");
        try {
          Display.setMode(Number(sid), Number(idx));
          currentModeIds.set(sid, before);
        } catch {
          // 回滚失败只能如实报告
        }
      }
      emit({ type: "display.reverted", payload: { mode: before } });
    }, revertInSecs * 1000);
    reverts.set(String(screenId), { timer, snapshotId: before });
    emit({ type: "display.changed", payload: { mode: modeId } });
    return { revertInSecs };
  },
  confirm(): void {
    for (const entry of reverts.values()) clearTimeout(entry.timer);
    reverts.clear();
    displaySnapshot = null;
  },
  restore(): void {
    const pending = [...reverts.values()];
    for (const entry of pending) clearTimeout(entry.timer);
    reverts.clear();
    displaySnapshot = null;
    for (const entry of pending) {
      if (!entry.snapshotId) continue;
      const [sid, idx] = entry.snapshotId.split(":");
      try {
        Display.setMode(Number(sid), Number(idx));
        currentModeIds.set(sid, entry.snapshotId);
      } catch {
        // 同上
      }
    }
  },
};
