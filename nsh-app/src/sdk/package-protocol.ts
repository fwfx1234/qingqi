// 跨 NSH 引擎传输回调、可调用句柄与二进制数据。
export type RemoteFunction = (...args: any[]) => any;

type FunctionRegistry = (fn: RemoteFunction) => string;
type FunctionResolver = (id: string) => RemoteFunction;

export function encodeValue(value: unknown, register: FunctionRegistry): unknown {
  if (typeof value === "function") return { $qingqi: "function", id: register(value as RemoteFunction) };
  if (value instanceof Uint8Array) return { $qingqi: "bytes", data: Array.from(value) };
  if (Array.isArray(value)) return value.map((item) => encodeValue(item, register));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key, encodeValue(typeof item === "function" ? item.bind(value) : item, register),
    ]));
  }
  return value;
}

export function decodeValue(value: unknown, resolve: FunctionResolver): any {
  if (Array.isArray(value)) return value.map((item) => decodeValue(item, resolve));
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.$qingqi === "function" && typeof record.id === "string") return resolve(record.id);
    if (record.$qingqi === "bytes" && Array.isArray(record.data)) return new Uint8Array(record.data as number[]);
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, decodeValue(item, resolve)]));
  }
  return value;
}

export function describeError(error: unknown): { code: string; message: string } {
  const value = error as { code?: string; message?: string } | null;
  return { code: value?.code ?? "E_INTERNAL", message: value?.message ?? String(error) };
}

export function announceReady(post: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(post));
}
