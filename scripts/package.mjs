#!/usr/bin/env node
// 打包宿主（macOS / Windows / …），并在终端里显示一行实时状态。
//
// 为什么需要这层：
//   `nsh package` 每个步骤只在**完成后**打印一行。其中「现编 release runner」
//   是一次 fat LTO + 单 codegen unit 的链接，本机约 1.5 分钟完全没有输出，
//   看起来就像卡死。本脚本给 `nsh -v package` 的 cargo 输出加一层状态栏：
//   spinner、已用时、当前阶段，以及「长时间无输出属正常」的提示。
//
// 用法：
//   node scripts/package.mjs macos --out ../dist/macos
//   node scripts/package.mjs windows --out ../dist/windows
//   npm run package:macos
//
// 其余参数原样透传给 `nsh package`（--sign / --app-version / --format …）：
//   npm run package:macos -- --app-version 0.9.3 --sign "Developer ID Application: …"

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "nsh-app");

const IS_TTY = Boolean(process.stdout.isTTY);
const COLOR = IS_TTY && !process.env.NO_COLOR;
const CLEAR = "\r\x1b[2K";
const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const paint = {
  dim: (text) => (COLOR ? `\x1b[2m${text}\x1b[0m` : text),
  bold: (text) => (COLOR ? `\x1b[1m${text}\x1b[0m` : text),
  red: (text) => (COLOR ? `\x1b[31m${text}\x1b[0m` : text),
  green: (text) => (COLOR ? `\x1b[32m${text}\x1b[0m` : text),
  yellow: (text) => (COLOR ? `\x1b[33m${text}\x1b[0m` : text),
  cyan: (text) => (COLOR ? `\x1b[36m${text}\x1b[0m` : text),
};

const USAGE = `打包宿主并显示进度。

用法：
  node scripts/package.mjs [target] [nsh package 的参数…]

target        默认 macos（可用值见 nsh package --help）
  --out, -o   输出目录，相对 nsh-app/（默认 .nsh/out）
  --verbose   显示 nsh 的全部输出（包括被默认隐藏的 feature 取舍日志）
  --no-registry  跳过 scripts/gen-registry.mjs --release
  --help      显示本说明

示例：
  node scripts/package.mjs macos --out ../dist/macos
  node scripts/package.mjs macos --app-version 0.9.3 --sign "Developer ID Application: …"
  npm run package:macos`;

function parseArgs(argv) {
  const options = { target: "macos", out: null, verbose: false, registry: true, help: false, forwarded: [] };
  let index = 0;
  // 只有第一个参数可能是 target；其余位置参数属于 `nsh package`（例如 ENTRY），原样透传。
  if (argv[0] && !argv[0].startsWith("-")) {
    options.target = argv[0];
    index = 1;
  }
  for (; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--verbose" || argument === "-v") {
      options.verbose = true;
    } else if (argument === "--no-registry") {
      options.registry = false;
    } else if (argument === "--target") {
      options.target = argv[++index] ?? options.target;
    } else if (argument.startsWith("--target=")) {
      options.target = argument.slice("--target=".length);
    } else if (argument === "--out" || argument === "-o") {
      options.out = argv[++index] ?? options.out;
      options.forwarded.push("--out", options.out);
    } else if (argument.startsWith("--out=")) {
      options.out = argument.slice("--out=".length);
      options.forwarded.push(argument);
    } else {
      options.forwarded.push(argument);
    }
  }
  return options;
}

function appMeta() {
  try {
    const manifest = JSON.parse(readFileSync(join(APP, "nsh.json"), "utf8"));
    return { name: manifest.name || "app", version: manifest.version || "" };
  } catch {
    return { name: "app", version: "" };
  }
}

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

function elapsedText(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** 仓库内的路径显示为相对路径；仓库外保持绝对路径，便于复制。 */
function displayPath(path) {
  const relativePath = relative(ROOT, path);
  return relativePath.startsWith("..") ? path : relativePath;
}

function summarise(outDir) {
  if (!existsSync(outDir)) return [];
  return readdirSync(outDir)
    .filter((name) => !name.startsWith("."))
    .map((name) => join(outDir, name));
}

/** 一行状态栏 + 阶段解析。 */
function createProgress(options) {
  let phase = "准备打包";
  let hint = "";
  let startedAt = Date.now();
  let lastOutputAt = Date.now();
  let timer = null;
  let painted = false;
  let lastPaint = "";

  const status = () => {
    const idle = Date.now() - lastOutputAt > 10_000;
    const notes = [hint, idle ? "长时间无输出属正常" : ""].filter(Boolean);
    const frame = FRAMES[Math.floor(Date.now() / 120) % FRAMES.length];
    return `${paint.cyan(frame)} ${elapsedText(Date.now() - startedAt)} · ${phase}${notes.length ? paint.dim(` · ${notes.join(" · ")}`) : ""}`;
  };

  const paintStatus = () => {
    if (!IS_TTY || !timer) return;
    const line = `  ${status()}`;
    if (line === lastPaint) return;
    process.stdout.write(CLEAR + line);
    lastPaint = line;
    painted = true;
  };

  const log = (text = "") => {
    if (IS_TTY && painted) {
      process.stdout.write(CLEAR);
      painted = false;
      lastPaint = "";
    }
    process.stdout.write(`  ${text}\n`);
    lastOutputAt = Date.now();
    paintStatus();
  };

  const observe = (rawLine) => {
    const line = stripAnsi(rawLine).trimEnd();
    const text = line.trim();
    if (!text) return;

    // feature 取舍只在 --verbose 下显示，否则会把真正的进度淹没。
    if (/^(keep|leave out) `/.test(text) && !options.verbose) return;

    if (/^Compiling\s+/.test(text)) {
      const crate = text.replace(/^Compiling\s+/, "").split(/\s+/)[0];
      phase = `编译 ${crate}`;
      hint = "release runner 的 fat LTO 链接，通常 1–2 分钟";
    } else if (/^Finished\s+`runner`/.test(text)) {
      phase = "生成安装包";
      hint = "签名并拷贝运行时";
    } else if (/built the release runner/.test(text)) {
      phase = "生成安装包";
      hint = "签名并拷贝运行时";
    }

    if (text.startsWith("✓")) {
      log(paint.green("✓") + text.slice(1));
    } else {
      log(text);
    }
  };

  const start = (firstPhase) => {
    phase = firstPhase;
    hint = "";
    startedAt = Date.now();
    lastOutputAt = startedAt;
    timer = setInterval(() => {
      if (IS_TTY) {
        paintStatus();
      } else if (Date.now() - lastOutputAt >= 15_000) {
        // 非 TTY（CI、IDE 任务面板）不刷 \r，改为每 15 秒补一行心跳。
        log(paint.dim(`… ${elapsedText(Date.now() - startedAt)} · ${phase}${hint ? ` · ${hint}` : ""}`));
      }
    }, IS_TTY ? 120 : 5_000);
  };

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (IS_TTY && painted) {
      process.stdout.write(CLEAR);
      painted = false;
    }
  };

  return { start, stop, observe, log, elapsed: () => Date.now() - startedAt };
}

function streamLines(stream, onLine) {
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      onLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
  });
  stream.on("end", () => {
    if (buffer) onLine(buffer);
  });
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const meta = appMeta();
  const target = options.target;
  const outDir = resolve(APP, options.out ?? ".nsh/out");

  console.log("");
  console.log(`  ${paint.bold(`打包 ${meta.name}${meta.version ? ` ${meta.version}` : ""}`)} ${paint.dim("→")} ${target}`);
  console.log(`  ${paint.dim("输出")} ${displayPath(outDir)}`);
  if (target === "macos") {
    console.log(
      `  ${paint.dim("提示")} release runner 用 fat LTO 单 CGU 链接，每次打包约 1.5 分钟；`,
    );
    console.log(`       ${paint.dim("这一步只有开始和结束两行，中间没有输出是正常的。")}`);
  }
  console.log("");

  if (options.registry) {
    const registry = spawnSync(process.execPath, [join(ROOT, "scripts", "gen-registry.mjs"), "--release"], {
      cwd: ROOT,
      stdio: "inherit",
    });
    if (registry.error) {
      console.error(`  ${paint.red("✖")} 无法执行 gen-registry.mjs：${registry.error.message}`);
      process.exitCode = 1;
      return;
    }
    if (registry.status !== 0) {
      console.error(`  ${paint.red("✖")} 生成发布清单失败（退出码 ${registry.status}）`);
      process.exitCode = registry.status ?? 1;
      return;
    }
    console.log("");
  }

  const progress = createProgress(options);
  progress.start(`打包 ${target}`);
  const forwarded = ["-v", "package", "--target", target, ...options.forwarded];
  let finished = false;
  const child = spawn("nsh", forwarded, {
    cwd: APP,
    env: process.env,
    stdio: ["inherit", "pipe", "pipe"],
  });

  const interrupt = (signal) => {
    if (finished) {
      process.exit(130);
    }
    // 终端里的 Ctrl-C 同组进程都会收到；这里兜住「只给本进程发信号」的情况。
    try {
      child.kill(signal);
    } catch {
      // 子进程已经退出。
    }
    setTimeout(() => process.exit(130), 10_000).unref();
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => interrupt(signal));
  }

  streamLines(child.stdout, progress.observe);
  streamLines(child.stderr, progress.observe);

  child.on("error", (error) => {
    if (finished) return;
    finished = true;
    progress.stop();
    if (error.code === "ENOENT") {
      progress.log(`${paint.red("✖")} 找不到 nsh：请先安装 NSH CLI（https://nsh.dev/docs/installation）`);
    } else {
      progress.log(`${paint.red("✖")} 启动 nsh 失败：${error.message}`);
    }
    process.exitCode = 1;
  });

  child.on("close", (code, signal) => {
    if (finished) return;
    finished = true;
    progress.stop();

    if (signal) {
      progress.log(`${paint.yellow("■")} 已取消（${signal}）`);
      process.exitCode = 130;
      return;
    }
    if (code !== 0) {
      progress.log(`${paint.red("✖")} 打包失败（退出码 ${code}），用时 ${elapsedText(progress.elapsed())}`);
      if (!options.verbose) progress.log(paint.dim("需要完整输出时加 --verbose"));
      process.exitCode = code ?? 1;
      return;
    }

    progress.log(
      `${paint.green("✔")} 打包完成，用时 ${paint.bold(elapsedText(progress.elapsed()))}`,
    );
    for (const artifact of summarise(outDir)) {
      progress.log(`${paint.dim("产物")} ${displayPath(artifact)}`);
    }
  });
}

main();
