#!/usr/bin/env node
// 同步仓库根清单：`nsh-app/nsh.json` 是唯一事实源，根 `nsh.json` 由它生成。
//
// 根清单只比应用清单多一层路径前缀（`nsh-app/`）与 `entry`，这样在仓库根
// 直接执行 `nsh run` / `nsh check` 也能工作。手改根清单会在 CI 被 `--check` 拦下。
//
// 用法：
//   node scripts/sync-manifest.mjs          # 写入根 nsh.json
//   node scripts/sync-manifest.mjs --check  # 只校验，不一致时退出码 1

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "nsh-app", "nsh.json");
const TARGET = join(ROOT, "nsh.json");
const APP_PREFIX = "nsh-app/";

/** 把应用内的相对路径改成从仓库根算起的路径。 */
function fromRoot(path) {
  if (typeof path !== "string" || path.length === 0) return path;
  return path.startsWith(APP_PREFIX) ? path : `${APP_PREFIX}${path}`;
}

/** 由应用清单推导根清单，保持字段顺序稳定，避免无意义 diff。 */
function buildRootManifest(app) {
  const dependencies = {};
  for (const [name, spec] of Object.entries(app.dependencies ?? {})) {
    dependencies[name] = spec && typeof spec === "object" && spec.path
      ? { ...spec, path: fromRoot(spec.path) }
      : spec;
  }

  return {
    name: app.name,
    id: app.id,
    version: app.version,
    icon: fromRoot(app.icon),
    build: app.build,
    entry: `${APP_PREFIX}App.tsx`,
    theme: fromRoot(app.theme),
    dependencies,
    capabilities: app.capabilities,
    macos: app.macos,
  };
}

function serialize(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function main() {
  const check = process.argv.includes("--check");
  const app = JSON.parse(readFileSync(SOURCE, "utf8"));
  const expected = serialize(buildRootManifest(app));

  if (check) {
    let actual = "";
    try {
      actual = readFileSync(TARGET, "utf8");
    } catch {
      console.error("nsh.json: 根清单不存在，请运行 node scripts/sync-manifest.mjs");
      process.exitCode = 1;
      return;
    }
    if (actual !== expected) {
      console.error("nsh.json: 根清单与 nsh-app/nsh.json 不一致，请运行 node scripts/sync-manifest.mjs");
      process.exitCode = 1;
      return;
    }
    console.log("nsh.json: 根清单已同步");
    return;
  }

  writeFileSync(TARGET, expected, "utf8");
  console.log("nsh.json: 已由 nsh-app/nsh.json 生成");
}

main();
