// 宿主数据目录与路径约定：所有插件的 store / db / secrets 都落在这里。
// 目录结构：<data>/qingqi/{store,db,secrets,logs,plugins,clipboard}
import * as fsp from "fs/promises";
import process from "process";
import { homedir } from "os";

function baseDir(): string {
  const data = process.dataDir;
  if (data) return `${data}`;
  return `${homedir()}/.qingqi`;
}

export const ROOT = `${baseDir()}/qingqi`;

export const paths = {
  data: ROOT,
  root: ROOT,
  store: `${ROOT}/store`,
  db: `${ROOT}/db`,
  secrets: `${ROOT}/secrets`,
  logs: `${ROOT}/logs`,
  plugins: `${ROOT}/plugins`,
  clipboard: `${ROOT}/clipboard`,
  /** 应用索引与图标缓存（Rust Apps 模块写入）。 */
  cache: `${ROOT}/cache`,
  config: `${ROOT}/config`,
  home: homedir(),
  desktop: `${homedir()}/Desktop`,
  downloads: `${homedir()}/Downloads`,
  temp: process.env.TMPDIR ?? process.env.TEMP ?? "/tmp",
};

let ensured: Promise<void> | null = null;

/** 首次使用时创建目录；失败不阻塞启动。 */
export function ensureDirs(): Promise<void> {
  if (!ensured) {
    ensured = Promise.all(
      Object.entries(paths)
        .filter(([key]) => !["home", "desktop", "downloads", "temp"].includes(key))
        .map(([, dir]) => fsp.mkdir(dir, { recursive: true }).catch(() => {}))
    ).then(() => {});
  }
  return ensured;
}

/** 插件 id 转安全文件名：保留字母数字与点，其余替换为下划线。 */
export function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9._-]/g, "_");
}
