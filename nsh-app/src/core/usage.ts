// 使用度（frecency）：半年内使用次数按 7 天半衰期衰减。
// 独立成层供 catalog 排序、runtime 记录、app-index 启动共用，消除 catalog ↔ runtime 循环。
import { signal } from "nsh";
import { query, run } from "./db";

const OWNER = "com.qingqi.host";
const TABLE = "q_com_qingqi_host_frecency";
let schemaReady = false;

/** 使用度数据是否已装载。 */
export const frequencyReady = signal(false);

/**
 * 使用度版本号：每次装载或记录成功就 +1。
 *
 * 排序读的是普通 `Map`（`frecencyScore` 必须是纯函数，才能在测试里直接断言），
 * 响应式系统盯不到这种外部状态。搜索结果的 `computed` 读一次这个信号，
 * 就能在「刚启动过一个应用」之后重新排序——否则输入没变（`query` 等值不通知），
 * 列表顺序会永远停在上一次渲染。
 */
export const usageTick = signal(0);

const frecency = new Map<string, number[]>();

function ensureSchema() {
  if (schemaReady) return;
  schemaReady = true;
  try {
    run(OWNER, `CREATE TABLE IF NOT EXISTS ${TABLE} (command_id TEXT PRIMARY KEY, at INTEGER NOT NULL)`);
  } catch {
    // 排序降级为无 frecency，不影响搜索。
  }
}

/** 命令 id：插件功能用 `<pluginId>#<featureId>`，历史上就这么存使用度。 */
export function commandId(pluginId: string, featureId: string): string {
  return `${pluginId}#${featureId}`;
}

/**
 * 使用度分数：半年内的使用次数，按 7 天半衰期衰减。
 * @param id 使用度键（应用 `app:<path>`，插件 `<pluginId>#<featureId>`）。
 * @param now 当前时间（毫秒）。
 * @returns 衰减后的分数。
 */
export function frecencyScore(id: string, now = Date.now()): number {
  const uses = frecency.get(id);
  if (!uses?.length) return 0;
  const halfLife = 7 * 24 * 3600 * 1000;
  let score = 0;
  for (const at of uses) {
    const age = now - at;
    if (age < 0) continue;
    score += Math.pow(0.5, age / halfLife);
  }
  return score;
}

/** 装载使用度记录。表缺失时从空开始，不阻塞启动。 */
export function loadFrecency(): void {
  ensureSchema();
  try {
    const rows = query(OWNER, `SELECT command_id, at FROM ${TABLE}`);
    for (const row of rows) {
      const id = String(row.command_id);
      const list = frecency.get(id) ?? [];
      list.push(Number(row.at));
      frecency.set(id, list);
    }
  } catch {
    // 首次启动没有表：从空开始。
  }
  frequencyReady.set(true);
  // 装载完成让排序重算一次：启动瞬间的列表可能已经按空使用度排过序。
  usageTick.update((value) => value + 1);
}

/**
 * 记录一次使用：内存里留最近 200 条（衰减后权重已可忽略），数据库全量保留。
 * @param id 使用度键。
 */
export function recordUse(id: string): void {
  ensureSchema();
  const now = Date.now();
  const list = frecency.get(id) ?? [];
  list.push(now);
  frecency.set(id, list.slice(-200));
  try {
    run(OWNER, `INSERT INTO ${TABLE} (command_id, at) VALUES (?, ?)`, [id, now]);
  } catch {
    // 记录失败不影响使用。
  }
  // 内存里的使用度已经变了：通知排序重算（见 usageTick）。
  usageTick.update((value) => value + 1);
}
