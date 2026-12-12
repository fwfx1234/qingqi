// 抓包重放关注点：把选中的请求按次数 / 间隔重新发一遍，统计成功数。
//
// 规则层（断点 / 改写 / Mock / 弱网）在 use-capture-rules；这里只依赖当前记录的访问器。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { CaptureEntry, Qingqi } from "../../src/sdk/types";
import { headerLines } from "../../src/ui/format";

/** 重放模型：在 `useCapture` 里调用一次。 */
export function useCaptureReplay(
  qingqi: Qingqi,
  notice: Signal<string>,
  current: () => CaptureEntry | undefined
) {
  const replayCount = signal("10");
  const replayGap = signal("500");
  const replayState = signal("");

  /** 重放当前选中的请求若干次，间隔按毫秒计（继续用宿主 HTTP 客户端发）。 */
  const replay = async () => {
    const entry = current();
    if (!entry) {
      notice.set("先选中一条请求再重放");
      return;
    }
    const total = Math.max(1, Math.min(100, Number(replayCount()) || 1));
    const gap = Math.max(0, Math.min(10_000, Number(replayGap()) || 0));
    const headers: Record<string, string> = {};
    for (const line of headerLines(entry.requestHeaders)) {
      const name = line.name.toLowerCase();
      if (name === "host" || name === "connection" || name === "content-length" || name === "proxy-connection") {
        continue;
      }
      headers[line.name] = line.value;
    }
    replayState.set(`重放中 0/${total}`);
    let ok = 0;
    for (let index = 0; index < total; index += 1) {
      try {
        const response = await qingqi.net.request({
          url: `${entry.scheme}://${entry.host}${entry.path}`,
          method: entry.method,
          headers,
          body: entry.requestBody || undefined,
          timeoutMs: 20_000,
        });
        if (response.status > 0 && response.status < 500) ok += 1;
      } catch {
        // 单次失败不影响后续重放，最终按成功数报出。
      }
      replayState.set(`重放中 ${index + 1}/${total}`);
      if (gap > 0 && index + 1 < total) await new Promise((done) => setTimeout(done, gap));
    }
    replayState.set(`重放完成：${ok}/${total} 次成功`);
    notice.set(`重放完成：${ok}/${total} 次成功`);
  };

  return { replayCount, replayGap, replayState, replay };
}

/** 重放模型类型。 */
export type CaptureReplayModel = ReturnType<typeof useCaptureReplay>;
