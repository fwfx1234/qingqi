import { expect, test } from "nsh/test";
import { announceReady, decodeValue, encodeValue } from "../../src/sdk/package-protocol";

test("原生插件等待两帧后报告 ready", () => {
  const previous = globalThis.requestAnimationFrame;
  const frames: ((time: number) => void)[] = [];
  let ready = false;
  globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
  try {
    announceReady(() => { ready = true; });
    expect(ready).toBe(false);
    frames.shift()?.(0);
    expect(ready).toBe(false);
    frames.shift()?.(0);
    expect(ready).toBe(true);
  } finally {
    globalThis.requestAnimationFrame = previous;
  }
});

test("原生传输保留回调、句柄方法和二进制数据", () => {
  const functions = new Map<string, (...args: any[]) => any>();
  const source = { count: 3, add(value: number) { return this.count + value; }, bytes: new Uint8Array([0, 128, 255]) };
  const encoded = encodeValue(source, (fn) => { const id = String(functions.size); functions.set(id, fn); return id; });
  const decoded = decodeValue(JSON.parse(JSON.stringify(encoded)), (id) => functions.get(id)!);
  expect(decoded.add(2)).toBe(5);
  expect(Array.from(decoded.bytes)).toEqual([0, 128, 255]);
});
