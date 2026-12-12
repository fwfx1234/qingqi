// 官方原生插件构建。开发签名密钥保存在已忽略的 .nsh/ 下。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({ options: {
  host: { type: "string", default: "0.9.2" },
  only: { type: "string" }, out: { type: "string", default: "dist/plugins" },
  key: { type: "string" }, cert: { type: "string" }, help: { type: "boolean", short: "h" },
  probe: { type: "boolean" },
} });
function run(args, cwd = root) {
  const result = spawnSync("nsh", args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`nsh ${args[0]} 失败`);
}
if (values.help) {
  console.log("用法：npm run plugins -- [--only qr-code] [--out dist/plugins] [--key release.secret --cert release.cert] [--probe]");
} else {
  if (Boolean(values.key) !== Boolean(values.cert)) throw new Error("--key 和 --cert 需要一起提供");
  let key = values.key && resolve(values.key);
  let cert = values.cert && resolve(values.cert);
  if (!key) {
    const keys = join(root, ".nsh", "plugin-dev-keys");
    mkdirSync(keys, { recursive: true });
    if (!existsSync(join(keys, "root.secret"))) run(["keygen", join(keys, "root")]);
    if (!existsSync(join(keys, "release.secret"))) run(["keygen", join(keys, "release")]);
    key = join(keys, "release.secret");
    cert = join(keys, "release.cert");
    run(["certify", "--root", join(keys, "root.secret"), "--key", join(keys, "release.pub"), "--apps", "com.qingqi.*", "-o", cert]);
    console.log(`使用本地开发签名。开启验证时将 ${join(keys, "root.pub")} 的公钥加入 nsh-app/plugin-roots.json 后重建宿主。`);
  }
  const plugins = join(root, "nsh-app", values.probe ? "tests" : "plugins");
  const available = readdirSync(plugins).filter((name) => existsSync(join(plugins, name, "nsh.json"))).sort();
  const selected = values.probe ? ["package-probe"] : values.only ? values.only.split(",").map((name) => name.trim()).filter(Boolean) : available;
  for (const name of selected) if (!available.includes(name) || !existsSync(join(plugins, name, "package.tsx"))) throw new Error(`插件 ${name} 缺少 package.tsx 原生入口`);
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const entries = [];
  for (const name of selected) {
    const directory = join(plugins, name);
    const config = JSON.parse(readFileSync(join(directory, "nsh.json"), "utf8"));
    const metadata = JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8"));
    const file = `${config.id}-${config.version}.nshpkg`;
    const destination = values.probe ? "/tmp/qingqi-package-probe.nshpkg" : join(out, file);
    run(["publish", directory, "--key", key, "--cert", cert, "--out", destination]);
    run(["verify", destination]);
    entries.push({ id: config.id, name: metadata.manifest.name, version: config.version,
      build: config.build, apiVersion: metadata.manifest.apiVersion ?? "1.0", minRuntime: config.minRuntime ?? "0.9.0",
      minHost: values.host, description: metadata.manifest.description, icon: metadata.manifest.icon,
      file, size: statSync(destination).size, sha256: createHash("sha256").update(readFileSync(destination)).digest("hex") });
  }
  if (!values.probe) writeFileSync(join(out, "plugins.json"), JSON.stringify({ schema: 2, plugins: entries }, null, 2) + "\n");
  console.log(`已构建 ${entries.length} 个原生插件 → ${values.probe ? "/tmp/qingqi-package-probe.nshpkg" : out}`);
}
