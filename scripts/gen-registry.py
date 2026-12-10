#!/usr/bin/env python3
"""生成随宿主编译的插件清单（`nsh-app/src/core/registry.generated.ts`）。

宿主只有两种插件来源：
  1. 随宿主编译（本文件列出，dev 默认全部插件）；
  2. 运行期安装的 web 插件包（`<dataDir>/qingqi/plugins/<id>/`，见 docs/distribution.md）。

发布构建要「主程序只带内置剪贴板」，用 `--release` 生成空清单即可。

用法：
  python3 scripts/gen-registry.py                     # 开发：全部插件随宿主
  python3 scripts/gen-registry.py --release           # 发布：一个都不带
  python3 scripts/gen-registry.py --only qr-code,ssh  # 只带指定插件
"""

import argparse
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLUGINS = os.path.join(ROOT, "nsh-app", "plugins")
OUT = os.path.join(ROOT, "nsh-app", "src", "core", "registry.generated.ts")

HEADER = [
    "// 生成文件：随宿主编译的插件清单。由 scripts/gen-registry.py 维护，请勿手改。",
    "//",
    "// 发布构建只内置剪贴板等 `src/builtin/` 插件，其余插件走 web 插件包（docs/distribution.md）。",
]


def detect():
    """列出带 `index.tsx` 的插件目录。"""
    found = []
    for name in sorted(os.listdir(PLUGINS)):
        directory = os.path.join(PLUGINS, name)
        if os.path.isfile(os.path.join(directory, "index.tsx")):
            found.append(name)
    return found


def main():
    parser = argparse.ArgumentParser(description="生成宿主内置插件清单")
    parser.add_argument("--release", action="store_true", help="不内置任何官方插件（发布用）")
    parser.add_argument("--only", default="", help="只内置这些目录名，逗号分隔")
    parser.add_argument("--out", default=OUT, help="输出文件路径")
    args = parser.parse_args()

    available = detect()
    if args.release:
        chosen = []
    elif args.only:
        wanted = [item.strip() for item in args.only.split(",") if item.strip()]
        unknown = [item for item in wanted if item not in available]
        if unknown:
            raise SystemExit(f"未知插件目录：{', '.join(unknown)}（可选：{', '.join(available)}）")
        chosen = wanted
    else:
        chosen = available

    lines = list(HEADER)
    lines.append('import type { PluginDefinition } from "../sdk/types";')
    for name in chosen:
        lines.append(f'import {ident(name)} from "../../plugins/{name}/index";')
    lines += ["", "/** 随宿主编译的插件（内联与独立窗口都用同一套契约）。 */"]
    lines.append("export const HOST_PLUGINS: PluginDefinition[] = [")
    for name in chosen:
        lines.append(f"  {ident(name)},")
    lines += ["];", ""]

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))
    print(f"registry: {len(chosen)} 个插件 → {os.path.relpath(args.out, ROOT)}")
    if not chosen:
        print("（发布模式：宿主不内置任何官方插件）")


def ident(name: str) -> str:
    """目录名转合法标识符：`qr-code` → `qrCode`。"""
    head, *rest = name.split("-")
    return head + "".join(part.capitalize() for part in rest)


if __name__ == "__main__":
    main()
