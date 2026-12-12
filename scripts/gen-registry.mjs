#!/usr/bin/env node
// 生成随宿主编译的插件清单（`nsh-app/src/core/registry.generated.ts`）。
//
// 宿主只有两种插件来源：
//   1. 随宿主编译（本文件列出，dev 默认全部插件）；
//   2. 运行期安装的原生 `.nshpkg` 插件包（`<dataDir>/qingqi/plugins/packages/<id>/`，见 docs/distribution.md）。
//
// 默认就是发布态：宿主包只带 `src/builtin/` 的内置插件，官方插件一律走 `.nshpkg`。
// 开发 / 端到端测试要调试官方插件时，显式执行 `--dev` 把它们临时编进宿主。
//
// 用法：
//   node scripts/gen-registry.mjs                     # 发布（默认）：一个官方插件都不带
//   node scripts/gen-registry.mjs --release           # 同上，CI 里写得更明确
//   node scripts/gen-registry.mjs --dev               # 开发：全部插件随宿主
//   node scripts/gen-registry.mjs --only qr-code,ssh  # 只带指定插件

import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS = join(ROOT, "nsh-app", "plugins");
const OUT = join(ROOT, "nsh-app", "src", "core", "registry.generated.ts");

const HEADER = [
  "// 生成文件：随宿主编译的插件清单。由 scripts/gen-registry.mjs 维护，请勿手改。",
  "//",
  "// 发布构建只内置剪贴板等 `src/builtin/` 插件，其余插件走原生 `.nshpkg` 包（docs/distribution.md）。",
];

/** 列出带 `index.tsx` 的插件目录。 */
function detect() {
  return readdirSync(PLUGINS)
    .sort()
    .filter((name) => statSync(join(PLUGINS, name)).isDirectory() && exists(join(PLUGINS, name, "index.tsx")));
}

function exists(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** 目录名转合法标识符：`qr-code` → `qrCode`。 */
function ident(name) {
  const [head, ...rest] = name.split("-");
  return head + rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join("");
}

function main() {
  const { values } = parseArgs({
    options: {
      release: { type: "boolean", default: false },
      dev: { type: "boolean", default: false },
      only: { type: "string", default: "" },
      out: { type: "string", default: OUT },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log("用法：node scripts/gen-registry.mjs [--release|--dev] [--only qr-code,ssh] [--out 路径]");
    return;
  }

  const available = detect();
  if (values.release && values.dev) {
    throw new Error("--release 与 --dev 不能同时用");
  }

  let chosen;
  if (values.only) {
    const wanted = values.only.split(",").map((item) => item.trim()).filter(Boolean);
    const unknown = wanted.filter((item) => !available.includes(item));
    if (unknown.length > 0) {
      throw new Error(`未知插件目录：${unknown.join(", ")}（可选：${available.join(", ")}）`);
    }
    chosen = wanted;
  } else if (values.dev) {
    chosen = available;
  } else {
    chosen = [];
  }

  const lines = [...HEADER];
  lines.push('import type { PluginDefinition } from "../sdk/types";');
  for (const name of chosen) {
    lines.push(`import ${ident(name)} from "../../plugins/${name}/index";`);
  }
  lines.push("", "/** 随宿主编译的插件（内联与独立窗口都用同一套契约）。 */");
  lines.push("export const HOST_PLUGINS: PluginDefinition[] = [");
  for (const name of chosen) {
    lines.push(`  ${ident(name)},`);
  }
  lines.push("];", "");

  const out = resolve(values.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n"), "utf8");
  console.log(`registry: ${chosen.length} 个插件 → ${relative(ROOT, out)}`);
  if (chosen.length === 0) {
    console.log("（发布模式：宿主不内置任何官方插件，官方插件走 .nshpkg）");
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
