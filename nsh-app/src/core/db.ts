// SQLite 低层封装：宿主与插件共用。
// 原生层只做「执行 / 查询」，这里负责：插件文件定位、表名前缀、事务、错误归一。
import { Db } from "qingqi-native";
import { ensureDirs, paths, safeId } from "./paths";

export class DbError extends Error {
  code: string;
  constructor(message: string) {
    super(message);
    this.name = "DbError";
    this.code = "E_INTERNAL";
  }
}

/**
 * 插件数据库文件路径。供宿主 API 直接调用原生 Db 模块时使用。
 * @param owner 插件 id。
 * @returns SQLite 文件的绝对路径。
 */
export function fileFor(owner: string): string {
  return `${paths.db}/${safeId(owner)}.sqlite`;
}

/** 表名前缀：同名表在不同插件之间不会冲突。 */
export function tableFor(owner: string, name: string): string {
  const prefix = `q_${safeId(owner).replace(/\./g, "_")}_`;
  return `${prefix}${name}`.replace(/[^a-zA-Z0-9_]/g, "_");
}

function call<T>(fn: () => { ok: boolean; error: string; data: string }): T {
  const outcome = fn();
  if (!outcome.ok) throw new DbError(outcome.error);
  try {
    return JSON.parse(outcome.data) as T;
  } catch {
    throw new DbError("invalid database response");
  }
}

/** 拒绝跨库 / 改配置的语句，工程隔离用，不是安全边界。 */
export function assertControlled(sql: string): void {
  const probe = sql.toLowerCase();
  const forbidden = ["attach ", "detach ", "pragma ", "vacuum "];
  for (const word of forbidden) {
    if (probe.trimStart().startsWith(word)) {
      throw new DbError(`statement not allowed: ${word.trim()}`);
    }
  }
}

export interface RunResult {
  changes: number;
  lastInsertId: number;
}

export function run(owner: string, sql: string, params: unknown[] = []): RunResult {
  assertControlled(sql);
  ensureDirs();
  return call<RunResult>(() => Db.exec(fileFor(owner), sql, JSON.stringify(params)));
}

export function query<T = Record<string, unknown>>(
  owner: string,
  sql: string,
  params: unknown[] = []
): T[] {
  assertControlled(sql);
  ensureDirs();
  return call<T[]>(() => Db.query(fileFor(owner), sql, JSON.stringify(params)));
}

export function batch(
  owner: string,
  ops: { sql: string; params?: unknown[] }[]
): RunResult {
  for (const op of ops) assertControlled(op.sql);
  ensureDirs();
  return call<RunResult>(() =>
    Db.batch(
      fileFor(owner),
      JSON.stringify(ops.map((op) => ({ sql: op.sql, params: op.params ?? [] })))
    )
  );
}

/** 一个事务：任一语句失败整体回滚。 */
export function transaction(
  owner: string,
  fn: (tx: { run: (sql: string, params?: unknown[]) => RunResult }) => void
): void {
  const ops: { sql: string; params?: unknown[] }[] = [];
  fn({ run: (sql, params = []) => (ops.push({ sql, params }), { changes: 0, lastInsertId: 0 }) });
  if (ops.length) batch(owner, ops);
}
