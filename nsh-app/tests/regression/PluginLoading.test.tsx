// 回归测试：插件 web 页与宿主之间的加载握手。
//
// 打开插件时页面自己的 html/body 是纯白/纯黑底，宿主必须先盖住加载层，
// 等页面报 ready 再显示；否则就会看到一次闪白/闪黑。
import { expect, test } from "nsh/test";
import { parseMessage } from "../../src/host/plugin-web/protocol";
import { announceReady } from "../../src/sdk/web-bridge";

test("ready 是宿主认识的插件消息", () => {
  expect(parseMessage('{"kind":"ready"}')).toEqual({ kind: "ready" });
  expect(parseMessage('{"kind":"note","text":"ok"}')).toEqual({ kind: "note", text: "ok" });
  expect(parseMessage('{"kind":"unknown"}')).toBeNull();
});

test("announceReady 等两帧后再告诉宿主", () => {
  type Raf = (callback: () => void) => number;
  const scope = globalThis as unknown as Record<string, unknown>;
  const previousRaf = scope.requestAnimationFrame;
  const previousNsh = scope.nsh;
  const frames: (() => void)[] = [];
  const posts: string[] = [];
  scope.requestAnimationFrame = ((callback: () => void) => {
    frames.push(callback);
    return frames.length;
  }) as Raf;
  scope.nsh = { postMessage: (data: string) => posts.push(data) };

  try {
    announceReady();
    expect(posts).toHaveLength(0);
    frames.shift()?.();
    expect(posts).toHaveLength(0);
    frames.shift()?.();
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0])).toEqual({ kind: "ready" });
  } finally {
    if (previousRaf === undefined) delete scope.requestAnimationFrame;
    else scope.requestAnimationFrame = previousRaf;
    if (previousNsh === undefined) delete scope.nsh;
    else scope.nsh = previousNsh;
  }
});
