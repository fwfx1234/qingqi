#!/usr/bin/env python3
"""生成桥接测试用的探针插件包（`Bridge.test.tsx` 的夹具）。

产物：`/tmp/qingqi-bridge-probe.nshplug`（约 2.7 MB —— 里面是完整的 nsh web 运行时，
所以不随仓库提交）。用真实 SDK 接口（`src/sdk/web-entry.ts` + `src/sdk/web-bridge.ts`）
打成 web 包，页面挂载后调 `qingqi.app.info()` / `qingqi.fs.write()` / `qingqi.clipboard.writeText()`。

用法：
    python3 scripts/build-probe.py
    cd nsh-app && nsh test Bridge.test.tsx --target macos
"""

import json
import os
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "nsh-app")
SOURCE = os.path.join(APP, "tests", "bridge-probe")
OUT = "/tmp/qingqi-bridge-probe.nshplug"


def main() -> None:
    entry = os.path.join(SOURCE, "web.tsx")
    if not os.path.isfile(entry):
        raise SystemExit(f"缺少探针入口：{entry}")

    scratch = tempfile.mkdtemp(prefix="qingqi-probe-")
    built = os.path.join(scratch, "dist")
    result = subprocess.run(
        ["nsh", "package", "--target", "web", entry, "--out", built],
        cwd=APP,
    )
    if result.returncode != 0:
        raise SystemExit("nsh package 失败：先确认 `nsh component add web` 已安装 web 运行时")

    # `nsh package --out X` 把站点写进 `X/<appId>/`，打包时压平成 `web/`。
    children = [name for name in os.listdir(built) if os.path.isdir(os.path.join(built, name))]
    if len(children) != 1:
        raise SystemExit(f"web 产物布局不像预期：{children}")
    site = os.path.join(built, children[0])

    manifest = {
        "id": "com.qingqi.bridge-probe",
        "name": "桥探针",
        "version": "1.0.0",
        "apiVersion": "1.0",
        "minHost": "0.9.2",
        "entry": "web/index.html",
        "icon": "zap",
        "description": "验证 web 插件与宿主的 RPC",
        "keywords": ["bridge"],
        "features": [
            {"id": "open", "title": "桥探针", "description": "验证 RPC 闭环", "cmds": ["bridge"]}
        ],
        "form": "inline",
    }

    temporary = OUT + ".part"
    with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("plugin.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        for base, _dirs, names in os.walk(site):
            for name in names:
                # 宿主静态服务不发 Content-Encoding，压缩副本用不上。
                if name.endswith((".gz", ".br")):
                    continue
                full = os.path.join(base, name)
                archive.write(full, os.path.join("web", os.path.relpath(full, site)))
    os.replace(temporary, OUT)
    print(f"→ {OUT} ({os.path.getsize(OUT)} B)")


if __name__ == "__main__":
    sys.exit(main())
