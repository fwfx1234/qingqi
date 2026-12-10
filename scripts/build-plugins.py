#!/usr/bin/env python3
"""构建官方插件包（`.nshplug`）并生成插件索引 `plugins.json`。

产物（全部由 CI 上传到 GitHub Release，见 docs/distribution.md）：

    dist/plugins/com.qingqi.qr-code-1.0.0.nshplug   单个插件（zip：plugin.json + web/）
    dist/plugins/plugins.json                       插件索引（版本 / 大小 / sha256）

插件包不随宿主发布：宿主只内置剪贴板等 `src/builtin/` 插件，其余插件从这里下载安装。

用法：
    python3 scripts/build-plugins.py                     # 构建全部带 web.tsx 的插件
    python3 scripts/build-plugins.py --only qr-code      # 只构建一个
    python3 scripts/build-plugins.py --skip-build        # 只重新打包（复用上次的 web/）
"""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tsmeta  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "nsh-app")
PLUGINS = os.path.join(APP, "plugins")


def plugin_version(directory: str) -> str:
    """插件版本：优先读插件自己的 `nsh.json`，缺省 1.0.0。"""
    path = os.path.join(directory, "nsh.json")
    if os.path.isfile(path):
        try:
            with open(path, encoding="utf-8") as handle:
                return str(json.load(handle).get("version") or "1.0.0")
        except (ValueError, OSError):
            pass
    return "1.0.0"


def sha256_of(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_web(directory: str, out: str) -> bool:
    """用 nsh 的 web 目标把插件界面打成静态站点（`index.html` + 资源）。

    `nsh package --out X` 会把站点写进 `X/<appId>/`；这里压平成 `X/` 本身，
    与 `plugin.json` 的 `entry: "web/index.html"` 对齐（宿主侧另有兜底，见 hoist）。
    """
    entry = os.path.join(directory, "web.tsx")
    if not os.path.isfile(entry):
        print(f"  跳过构建：没有 {os.path.relpath(entry, ROOT)}")
        return False
    if os.path.isdir(out):
        shutil.rmtree(out)
    scratch = out + ".build"
    if os.path.isdir(scratch):
        shutil.rmtree(scratch)
    command = ["nsh", "package", "--target", "web", entry, "--out", scratch]
    print("  $", " ".join(command[0:4]), "...")
    result = subprocess.run(command, cwd=APP)
    if result.returncode != 0:
        # 单个插件构建失败不阻塞整批：CI 里据此逐个补齐。
        print(f"  ⚠ nsh package 失败：{os.path.basename(directory)}（跳过该插件）")
        shutil.rmtree(scratch, ignore_errors=True)
        return False
    built = [name for name in os.listdir(scratch) if os.path.isdir(os.path.join(scratch, name))]
    if len(built) == 1:
        shutil.move(os.path.join(scratch, built[0]), out)
        shutil.rmtree(scratch, ignore_errors=True)
    else:
        # 布局不像预期：原样搬过去，交给宿主侧 hoist 兜底。
        shutil.move(scratch, out)
    return True


def package_json(meta: dict, version: str, host: str) -> dict:
    """`plugin.json`：宿主只读这一个文件做索引与入口。"""
    manifest = meta["manifest"] or {}
    return {
        "id": meta["id"],
        "name": manifest.get("name", meta["id"]),
        "version": version,
        "apiVersion": manifest.get("apiVersion", "1.0"),
        "minHost": host,
        "entry": "web/index.html",
        "icon": manifest.get("icon", "zap"),
        "description": manifest.get("description", ""),
        "keywords": manifest.get("keywords", []),
        "features": meta["features"] or [],
        "form": manifest.get("form", "inline"),
        "window": manifest.get("window", {}),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="构建插件包与插件索引")
    parser.add_argument("--out", default=os.path.join(ROOT, "dist", "plugins"), help="产物目录")
    parser.add_argument("--host", default="", help="最低宿主版本（写进 plugin.json 的 minHost）")
    parser.add_argument("--only", default="", help="只构建这些目录名，逗号分隔")
    parser.add_argument("--skip-build", action="store_true", help="跳过 nsh 构建，复用 staging 里的 web/")
    args = parser.parse_args()

    host = args.host
    if not host:
        root_manifest = os.path.join(APP, "nsh.json")
        with open(root_manifest, encoding="utf-8") as handle:
            host = json.load(handle).get("version", "0.0.0")

    names = sorted(
        name for name in os.listdir(PLUGINS)
        if os.path.isfile(os.path.join(PLUGINS, name, "manifest.ts"))
    )
    if args.only:
        wanted = [item.strip() for item in args.only.split(",") if item.strip()]
        unknown = [item for item in wanted if item not in names]
        if unknown:
            raise SystemExit(f"未知插件：{', '.join(unknown)}")
        names = wanted

    out_dir = args.out
    os.makedirs(out_dir, exist_ok=True)
    staging = os.path.join(out_dir, ".staging")
    os.makedirs(staging, exist_ok=True)

    entries = []
    for name in names:
        directory = os.path.join(PLUGINS, name)
        try:
            meta = tsmeta.load_plugin_meta(directory)
        except (OSError, ValueError) as error:
            print(f"跳过 {name}：{error}")
            continue
        # 模板插件没有界面，不发布成 web 包（它们由宿主 loader 直接解释）。
        if (meta["manifest"] or {}).get("type") == "template":
            print(f"跳过 {name}：template 插件不走 web 分发")
            continue
        version = plugin_version(directory)
        print(f"构建 {meta['id']} {version}")

        web_dir = os.path.join(staging, name, "web")
        if not args.skip_build:
            built = build_web(directory, web_dir)
            if not built and not os.path.isdir(web_dir):
                print("  跳过打包：没有可用的 web 产物（先补 web.tsx）")
                continue
        if not os.path.isdir(web_dir):
            print("  跳过打包：web/ 不存在")
            continue

        # 宿主静态服务不发 Content-Encoding，压缩副本用不上：打包时跳过即可，
        # 不必逐个删除（省掉上千次文件删除，也让产物直接小一半）。
        payload = package_json(meta, version, host)
        package_dir = os.path.join(staging, name)
        with open(os.path.join(package_dir, "plugin.json"), "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)

        file_name = f"{meta['id']}-{version}.nshplug"
        file_path = os.path.join(out_dir, file_name)
        with zipfile.ZipFile(file_path, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.write(os.path.join(package_dir, "plugin.json"), "plugin.json")
            for base, _, files in os.walk(web_dir):
                for name_in_dir in files:
                    if name_in_dir.endswith((".gz", ".br")):
                        continue
                    absolute = os.path.join(base, name_in_dir)
                    relative = os.path.relpath(absolute, package_dir)
                    archive.write(absolute, relative)

        entries.append({
            "id": payload["id"],
            "name": payload["name"],
            "version": version,
            "minHost": host,
            "description": payload["description"],
            "icon": payload["icon"],
            "size": os.path.getsize(file_path),
            "sha256": sha256_of(file_path),
            "file": file_name,
        })
        print(f"  → {os.path.relpath(file_path, ROOT)} ({entries[-1]['size']} B)")

    index = {"schema": 1, "host": host, "plugins": entries}
    index_path = os.path.join(out_dir, "plugins.json")
    with open(index_path, "w", encoding="utf-8") as handle:
        json.dump(index, handle, ensure_ascii=False, indent=2)
    print(f"索引：{os.path.relpath(index_path, ROOT)}（{len(entries)} 个插件）")


if __name__ == "__main__":
    main()
