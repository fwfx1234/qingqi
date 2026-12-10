#!/usr/bin/env python3
"""把各插件 index.tsx 里的 manifest / features 抽到同目录 manifest.ts。

生成物：
  plugins/<id>/manifest.ts   插件静态元数据（单一来源）
  plugins/manifests.ts       全部插件元数据汇总，注册阶段只读这个
  plugins/<id>/index.tsx     改为引用上面的 manifest，不再重复写字面量

用法：cd nsh-app && python3 ../scripts/gen-manifests.py
插件改了 manifest / features 后重跑一次即可。
"""

import os
import re

ROOT = "plugins"


def find_block(s, start):
    """start 指向 { 或 [，返回配对结束位置（含），跳过字符串与注释。"""
    opening = s[start]
    closing = "}" if opening == "{" else "]"
    depth = 0
    i = start
    quote = None
    while i < len(s):
        c = s[i]
        if quote:
            if c == "\\":
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "\"'`":
            quote = c
            i += 1
            continue
        if c == "/" and i + 1 < len(s) and s[i + 1] == "/":
            j = s.find("\n", i)
            i = len(s) if j < 0 else j
            continue
        if c == "/" and i + 1 < len(s) and s[i + 1] == "*":
            j = s.find("*/", i + 2)
            i = len(s) if j < 0 else j + 2
            continue
        if c == opening:
            depth += 1
        elif c == closing:
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return -1


def field(s, key, base=0):
    """在 s 中找 `key: {` 或 `key: [`，返回 (绝对起, 绝对止, 块文本)。"""
    m = re.search(r"\b" + re.escape(key) + r"\s*:\s*([{\[])", s)
    if not m:
        return None
    end = find_block(s, m.start(1))
    if end < 0:
        return None
    return base + m.start(), base + end, s[m.start(1):end]


def main():
    summaries = []
    for d in sorted(os.listdir(ROOT)):
        path = os.path.join(ROOT, d, "index.tsx")
        if not os.path.isfile(path):
            continue
        src = open(path).read()
        call = re.search(r"export default definePlugin\(\s*\{", src)
        if not call:
            continue
        obj_start = call.end() - 1
        obj_end = find_block(src, obj_start)
        if obj_end < 0:
            continue
        obj = src[obj_start:obj_end]

        idm = re.search(r'\bid:\s*["\']([^"\']+)["\']', obj)
        manifest = field(obj, "manifest", obj_start)
        contrib = field(obj, "contributes", obj_start)
        features = field(contrib[2], "features", contrib[0]) if contrib else None
        if not (idm and manifest and features):
            print("skip", d)
            continue
        ident = idm.group(1)

        # 1. manifest.ts —— 单一来源。features 用 FeatureDescriptor：definePlugin 会补全
        #    pluginId / pluginName / mode 等宿主注入字段。
        meta = [
            "// 生成文件：插件静态元数据，由 scripts/gen-manifests.py 维护，请勿手改。",
            'import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";',
            "",
            f'export const id = "{ident}";',
            "",
            "export const manifest: PluginManifest = " + manifest[2] + ";",
            "",
            "export const features: FeatureDescriptor[] = " + features[2] + ";",
            "",
        ]
        open(os.path.join(ROOT, d, "manifest.ts"), "w").write("\n".join(meta))

        # 2. index.tsx —— 用引用替换字面量（倒序替换，避免偏移失效）
        edits = [
            (manifest[0], manifest[1], "manifest"),
            (contrib[0], contrib[1], "contributes: { features }"),
            (obj_start + idm.start(), obj_start + idm.end(), "id"),
        ]
        for a, b, text in sorted(edits, reverse=True):
            src = src[:a] + text + src[b:]
        imp = re.search(r'import \{[^}]*\} from "\.\./\.\./src/sdk";\n', src)
        if imp:
            src = src[:imp.end()] + 'import { id, manifest, features } from "./manifest";\n' + src[imp.end():]
        else:
            first = src.find("\n")
            src = src[:first + 1] + 'import { id, manifest, features } from "./manifest";\n' + src[first + 1:]
        open(path, "w").write(src)

        key = d.replace("-", "_")
        summaries.append((ident, key, d))
        print("generated", d)

    # 3. 汇总：注册/搜索阶段只读这里，不加载插件实现
    out = [
        "// 生成文件：插件静态元数据汇总。注册/搜索阶段只读这里，不加载插件实现。",
        "// 由 scripts/gen-manifests.py 维护，请勿手改。",
        'import type { PluginManifest, FeatureDescriptor } from "../src/sdk/types";',
        "",
        "export interface PluginMeta {",
        "  id: string;",
        "  manifest: PluginManifest;",
        "  features: FeatureDescriptor[];",
        "}",
        "",
    ]
    for _, key, d in summaries:
        out.append(
            f'import {{ id as id_{key}, manifest as m_{key}, features as f_{key} }} from "./{d}/manifest";'
        )
    out += ["", "export const MANIFESTS: PluginMeta[] = ["]
    for _, key, _ in summaries:
        out.append(f"  {{ id: id_{key}, manifest: m_{key}, features: f_{key} }},")
    out += ["];", ""]
    open(os.path.join(ROOT, "manifests.ts"), "w").write("\n".join(out))
    print("summary", len(summaries))


if __name__ == "__main__":
    main()
