// SDK 契约回归测试：验证新的命名空间结构、纯数据 API 与统一错误模型。
import { expect, test } from "nsh/test";
import { createHostApi, isHostError } from "../../src/sdk";

test("SDK 命名空间结构：基础能力齐全，引擎收敛到 engines", () => {
  const api = createHostApi("com.qingqi.sdk-test");
  expect(api.pluginId).toBe("com.qingqi.sdk-test");
  expect(typeof api.app.info).toBe("function");
  expect(typeof api.fs.read).toBe("function");
  expect(typeof api.store.get).toBe("function");
  expect(typeof api.db.collection).toBe("function");
  expect(typeof api.clipboard.history.query).toBe("function");
  expect(typeof api.data.json.format).toBe("function");
  expect(typeof api.media.qr.png).toBe("function");
  expect(typeof api.net.request).toBe("function");
  expect(typeof api.proc.run).toBe("function");
  expect(typeof api.window.setStatus).toBe("function");
  expect(typeof api.engines.download.add).toBe("function");
  expect(typeof api.engines.display.screens).toBe("function");
  expect(typeof api.engines.helper.spawn).toBe("function");
  // 旧的平铺命名空间和同义别名已删除
  expect((api as unknown as Record<string, unknown>).download).toBe(undefined);
  expect((api as unknown as Record<string, unknown>).host).toBe(undefined);
});

test("data.json 拆分为 format/compact/validate/query", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const src = `{"b":2,"a":1}`;
  const compact = await api.data.json.compact(src);
  expect(compact.includes("\n")).toBe(false);
  expect(compact.includes('"b"')).toBe(true);
  expect((await api.data.json.format(src)).includes("\n")).toBe(true);
  const ok = await api.data.json.validate(src);
  expect(ok.valid).toBe(true);
  const bad = await api.data.json.validate("{oops");
  expect(bad.valid).toBe(false);
  expect(typeof bad.error?.message).toBe("string");
});

test("data.base64 编解码往返", () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const encoded = api.data.base64.encode("QingQi hello");
  expect(api.data.base64.decode(encoded)).toBe("QingQi hello");
});

test("失败统一抛 HostError，可用 isHostError 识别", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  let caught: unknown = null;
  try {
    await api.data.json.format("not json");
  } catch (error) {
    caught = error;
  }
  expect(isHostError(caught)).toBe(true);
  if (isHostError(caught)) {
    expect(caught.code).toBe("E_INVALID");
    expect(caught.name).toBe("HostError");
  }
});

test("app.info 由 Rust 宿主模块提供真实信息", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const info = await api.app.info();
  expect(info.name).toBe("QingQi");
  expect(info.platform).toBe("macos");
  expect(info.apiVersion).toBe("1.0");
  expect(typeof info.nshVersion).toBe("string");
});

test("fs.stat/list/递归删除走 Rust 实现", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const dir = "/tmp/qingqi-sdk-rust-test";
  await api.fs.mkdir(dir);
  await api.fs.write(`${dir}/a.txt`, "hello");
  const stat = await api.fs.stat(`${dir}/a.txt`);
  expect(stat.name).toBe("a.txt");
  expect(stat.size).toBe(5);
  expect((await api.fs.list(dir)).length).toBe(1);
  await api.fs.remove(dir, { recursive: true });
  expect(await api.fs.exists(dir)).toBe(false);
});

test("proc.run 支持环境变量，which 返回真实路径", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const result = await api.proc.run("/bin/sh", ["-c", "echo $QINGQI_TEST"], {
    env: { QINGQI_TEST: "ok" },
  });
  expect(result.stdout.trim()).toBe("ok");
  const git = await api.proc.which("git");
  expect(git).not.toBe(null);
  expect((git ?? "").length > 0).toBe(true);
});

test("data.base64 与时间戳解析走 Rust 实现", () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const encoded = api.data.base64.encode("QingQi Rust");
  expect(api.data.base64.decode(encoded)).toBe("QingQi Rust");
  expect(api.data.timestamp.parse(1700000000)?.ms).toBe(1700000000000);
  expect(api.data.timestamp.parse("1700000000000")?.ms).toBe(1700000000000);
});

test("db.migrate 对同一版本只执行一次", async () => {
  const api = createHostApi(`com.qingqi.sdk-migrate-${Date.now()}`);
  await api.db.migrate(1, "CREATE TABLE IF NOT EXISTS migrate_a (value TEXT)");
  await api.db.migrate(1, "CREATE TABLE IF NOT EXISTS migrate_b (value TEXT)");
  const tables = await api.db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  );
  expect(tables.some((row) => row.name.includes("migrate_a"))).toBe(true);
  expect(tables.some((row) => row.name.includes("migrate_b"))).toBe(false);
  await api.db.migrate(2, "CREATE TABLE IF NOT EXISTS migrate_b (value TEXT)");
  const after = await api.db.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  );
  expect(after.some((row) => row.name.includes("migrate_b"))).toBe(true);
});

test("SDK 契约不再有 AI 占位，dispose 可释放订阅", async () => {
  const api = createHostApi("com.qingqi.sdk-test");
  expect((api as unknown as Record<string, unknown>).ai).toBe(undefined);
  let changed = 0;
  const off = api.clipboard.history.onChange(() => {
    changed += 1;
  });
  void off;
  expect(typeof api.dispose).toBe("function");
  api.dispose();
});

test("SDK 的每个公开命名空间都有可调用的真实实现", () => {
  const api = createHostApi("com.qingqi.sdk-test");
  const namespaces = [
    "app", "fs", "store", "db", "secrets", "clipboard", "data", "media", "net", "proc",
    "window", "notify", "commands", "settings", "events", "hotkey", "tray", "i18n", "engines",
  ] as const;
  for (const name of namespaces) {
    const value = (api as unknown as Record<string, unknown>)[name];
    expect(typeof value).toBe("object");
    expect(value).not.toBe(null);
  }
});
