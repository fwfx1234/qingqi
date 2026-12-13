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
  /** 构造页的可编辑请求：从当前选中记录初始化，改完可直接发送。 */
  const draftUrl = signal("");
  const draftMethod = signal("GET");
  const draftBody = signal("");
  const sendState = signal("");
  /** 选中记录变化时把构造框同步成那条请求（只在空白或上次同源时覆盖，避免打字被冲掉）。 */
  let draftSourceId = 0;
  const syncDraft = () => {
    const entry = current();
    if (!entry || entry.id === draftSourceId) return;
    draftSourceId = entry.id;
    draftUrl.set(`${entry.scheme}://${entry.host}${entry.path}`);
    draftMethod.set(entry.method);
    draftBody.set(entry.requestBody);
    sendState.set("");
  };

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

  /** 把构造框里的请求发一次，结果（状态 / 耗时 / 体积）回写到状态栏。 */
  const send = async () => {
    const url = draftUrl().trim();
    if (!url) {
      sendState.set("请先填 URL");
      return;
    }
    sendState.set("发送中…");
    try {
      const response = await qingqi.net.request({
        url,
        method: draftMethod().trim() || "GET",
        body: draftBody() || undefined,
        timeoutMs: 20_000,
      });
      sendState.set(`${response.status} · ${response.timeMs} ms · ${response.size} B`);
      notice.set(`请求完成：${response.status}`);
    } catch (error) {
      sendState.set(`失败：${(error as { message?: string })?.message ?? String(error)}`);
    }
  };

  return {
    replayCount,
    replayGap,
    replayState,
    replay,
    draftUrl,
    draftMethod,
    draftBody,
    sendState,
    syncDraft,
    send,
  };
}

/** 重放模型类型。 */
export type CaptureReplayModel = ReturnType<typeof useCaptureReplay>;
