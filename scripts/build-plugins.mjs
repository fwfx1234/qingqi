#!/usr/bin/env node
// 构建官方插件包（`.nshplug`）并生成插件索引 `plugins.json`。
//
// 产物（全部由 CI 上传到 GitHub Release，见 docs/distribution.md）：
//
//   dist/plugins/com.qingqi.qr-code-1.0.0.nshplug   单个插件（zip：plugin.json + web/）
//   dist/plugins/plugins.json                       插件索引（版本 / 大小 / sha256）
//
// 插件包不随宿主发布：宿主只内置剪贴板等 `src/builtin/` 插件，其余插件从这里下载安装。
//
// 用法：
//   node scripts/build-plugins.mjs                     # 构建全部带 web.tsx 的插件
//   node scripts/build-plugins.mjs --only qr-code      # 只构建一个
//   node scripts/build-plugins.mjs --skip-build        # 只重新打包（复用上次的 web/）
//   node scripts/build-plugins.mjs --probe             # 生成 Bridge 测试探针包

import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { writeZip } from "./lib/zip.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "nsh-app");
const PLUGINS = join(APP, "plugins");
const PROBE_SOURCE = join(APP, "tests", "bridge-probe");
const PROBE_OUT = "/tmp/qingqi-bridge-probe.nshplug";

/** 插件自带清单：插件目录里的 manifest.json 是唯一元数据源。 */
function loadPluginMeta(directory) {
  const path = join(directory, "manifest.json");
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`${path}: manifest.json 不存在`);
    throw error;
  }
  if (!data.id || !data.manifest || !Array.isArray(data.features)) {
    throw new Error(`${path}: 缺少 id / manifest / features`);
  }
  return data;
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** 插件版本：优先读插件自己的 `nsh.json`，缺省 1.0.0。 */
function pluginVersion(directory) {
  const path = join(directory, "nsh.json");
  if (!isFile(path)) return "1.0.0";
  try {
    return String(JSON.parse(readFileSync(path, "utf8")).version || "1.0.0");
  } catch {
    return "1.0.0";
  }
}

function sha256Of(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * 用 nsh 的 web 目标把插件界面打成静态站点（`index.html` + 资源）。
 *
 * `nsh package --out X` 会把站点写进 `X/<appId>/`；这里压平成 `X/` 本身，
 * 与 `plugin.json` 的 `entry: "web/index.html"` 对齐（宿主侧另有兜底，见 hoist）。
 */
function buildWeb(directory, out) {
  const entry = join(directory, "web.tsx");
  if (!isFile(entry)) {
    console.log(`  跳过构建：没有 ${relative(ROOT, entry)}`);
    return false;
  }

  rmSync(out, { recursive: true, force: true });
  const scratch = `${out}.build`;
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(dirname(out), { recursive: true });

  const command = ["nsh", "package", "--target", "web", entry, "--out", scratch];
  console.log("  $", command.slice(0, 4).join(" "), "...");
  const result = spawnSync(command[0], command.slice(1), { cwd: APP, stdio: "inherit" });
  if (result.error) {
    throw new Error(`无法运行 nsh：${result.error.message}`);
  }
  if (result.status !== 0) {
    // 单个插件构建失败不阻塞整批：CI 里据此逐个补齐。
    console.log(`  ⚠ nsh package 失败：${directory.split(/[\\/]/).pop()}（跳过该插件）`);
    rmSync(scratch, { recursive: true, force: true });
    return false;
  }

  const built = readdirSync(scratch, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  if (built.length === 1) {
    renameSync(join(scratch, built[0]), out);
    rmSync(scratch, { recursive: true, force: true });
  } else {
    // 布局不像预期：原样搬过去，交给宿主侧 hoist 兜底。
    renameSync(scratch, out);
  }
  return true;
}

/** `plugin.json`：宿主只读这一个文件做索引与入口。 */
function packageJson(meta, version, host) {
  const manifest = meta.manifest ?? {};
  return {
    id: meta.id,
    name: manifest.name ?? meta.id,
    version,
    apiVersion: manifest.apiVersion ?? "1.0",
    minHost: host,
    entry: "web/index.html",
    icon: manifest.icon ?? "zap",
    description: manifest.description ?? "",
    keywords: manifest.keywords ?? [],
    features: meta.features ?? [],
    form: manifest.form ?? "inline",
    window: manifest.window ?? {},
  };
}

/** 桥接测试夹具：与插件包同一套 web 打包 + zip，只是入口来自 tests/bridge-probe。 */
function buildProbe() {
  const scratch = mkdtempSync(join(tmpdir(), "qingqi-probe-"));
  try {
    const webDir = join(scratch, "web");
    if (!buildWeb(PROBE_SOURCE, webDir)) throw new Error("探针 web 构建失败");

    const manifest = {
      id: "com.qingqi.bridge-probe",
      name: "桥探针",
      version: "1.0.0",
      apiVersion: "1.0",
      minHost: "0.9.2",
      entry: "web/index.html",
      icon: "zap",
      description: "验证 web 插件与宿主的 RPC",
      keywords: ["bridge"],
      features: [{ id: "open", title: "桥探针", description: "验证 RPC 闭环", cmds: ["bridge"] }],
      form: "inline",
    };

    const temporary = `${PROBE_OUT}.part`;
    writeZip(temporary, [
      { name: "plugin.json", data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8") },
      ...webFiles(webDir).map((absolute) => ({
        name: `web/${relative(webDir, absolute)}`,
        data: readFileSync(absolute),
      })),
    ]);
    renameSync(temporary, PROBE_OUT);
    console.log(`→ ${PROBE_OUT} (${statSync(PROBE_OUT).size} B)`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** 收集 web/ 下所有文件；宿主静态服务不发 Content-Encoding，压缩副本直接跳过。 */
function webFiles(root) {
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && !entry.name.endsWith(".gz") && !entry.name.endsWith(".br")) {
        files.push(absolute);
      }
    }
  };
  walk(root);
  return files;
}

function main() {
  const { values } = parseArgs({
    options: {
      out: { type: "string", default: join(ROOT, "dist", "plugins") },
      host: { type: "string", default: "" },
      only: { type: "string", default: "" },
      "skip-build": { type: "boolean", default: false },
      probe: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log(
      "用法：node scripts/build-plugins.mjs [--out dist/plugins] [--host 0.9.2] [--only qr-code,ssh] [--skip-build] [--probe]",
    );
    return;
  }

  if (values.probe) {
    buildProbe();
    return;
  }

  let host = values.host;
  if (!host) {
    host = JSON.parse(readFileSync(join(APP, "nsh.json"), "utf8")).version ?? "0.0.0";
  }

  let names = readdirSync(PLUGINS)
    .filter((name) => isDirectory(join(PLUGINS, name)) && isFile(join(PLUGINS, name, "manifest.json")))
    .sort();

  if (values.only) {
    const wanted = values.only.split(",").map((item) => item.trim()).filter(Boolean);
    const unknown = wanted.filter((item) => !names.includes(item));
    if (unknown.length > 0) throw new Error(`未知插件：${unknown.join(", ")}`);
    names = wanted;
  }

  const outDir = resolve(values.out);
  mkdirSync(outDir, { recursive: true });
  const staging = join(outDir, ".staging");
  mkdirSync(staging, { recursive: true });

  const entries = [];
  for (const name of names) {
    const directory = join(PLUGINS, name);
    let meta;
    try {
      meta = loadPluginMeta(directory);
    } catch (error) {
      console.log(`跳过 ${name}：${error.message}`);
      continue;
    }

    // 模板插件没有界面，不发布成 web 包（它们由宿主 loader 直接解释）。
    if ((meta.manifest ?? {}).type === "template") {
      console.log(`跳过 ${name}：template 插件不走 web 分发`);
      continue;
    }

    const version = pluginVersion(directory);
    console.log(`构建 ${meta.id} ${version}`);

    const webDir = join(staging, name, "web");
    if (!values["skip-build"]) {
      const built = buildWeb(directory, webDir);
      if (!built && !isDirectory(webDir)) {
        console.log("  跳过打包：没有可用的 web 产物（先补 web.tsx）");
        continue;
      }
    }
    if (!isDirectory(webDir)) {
      console.log("  跳过打包：web/ 不存在");
      continue;
    }

    const payload = packageJson(meta, version, host);
    const packageDir = join(staging, name);
    mkdirSync(packageDir, { recursive: true });
    const packagePath = join(packageDir, "plugin.json");
    writeFileSync(packagePath, JSON.stringify(payload, null, 2), "utf8");

    const fileName = `${meta.id}-${version}.nshplug`;
    const filePath = join(outDir, fileName);
    const zipEntries = [
      { name: "plugin.json", data: readFileSync(packagePath) },
      ...webFiles(webDir).map((absolute) => ({
        name: relative(packageDir, absolute),
        data: readFileSync(absolute),
      })),
    ];
    writeZip(filePath, zipEntries);

    entries.push({
      id: payload.id,
      name: payload.name,
      version,
      minHost: host,
      description: payload.description,
      icon: payload.icon,
      size: statSync(filePath).size,
      sha256: sha256Of(filePath),
      file: fileName,
    });
    console.log(`  → ${relative(ROOT, filePath)} (${entries.at(-1).size} B)`);
  }

  const index = { schema: 1, host, plugins: entries };
  const indexPath = join(outDir, "plugins.json");
  writeFileSync(indexPath, JSON.stringify(index, null, 2), "utf8");
  console.log(`索引：${relative(ROOT, indexPath)}（${entries.length} 个插件）`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
