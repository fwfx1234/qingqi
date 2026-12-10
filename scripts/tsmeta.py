#!/usr/bin/env python3
"""读插件目录里的 manifest.ts，取出 id / manifest / features。

manifest.ts 是 `scripts/gen-manifests.py` 生成的 TS 字面量（键不加引号、字符串可用单引号），
不是合法 JSON。这里用一个只认「对象 / 数组 / 字符串 / 数字 / 布尔 / null」的小解析器读它，
避免为打包再引入 node 工具链。
"""

import json
import os
import re


class Reader:
    """极简 JS 字面量解析器：只处理生成文件里出现的那几种形式。"""

    def __init__(self, text: str):
        self.s = text
        self.i = 0

    def skip(self) -> None:
        """跳过空白与 // /* */ 注释。"""
        while self.i < len(self.s):
            c = self.s[self.i]
            if c in " \t\r\n":
                self.i += 1
            elif c == "/" and self.s.startswith("//", self.i):
                end = self.s.find("\n", self.i)
                self.i = len(self.s) if end < 0 else end
            elif c == "/" and self.s.startswith("/*", self.i):
                end = self.s.find("*/", self.i + 2)
                self.i = len(self.s) if end < 0 else end + 2
            else:
                return

    def value(self):
        self.skip()
        c = self.s[self.i]
        if c == "{":
            return self.obj()
        if c == "[":
            return self.arr()
        if c in "\"'`":
            return self.string()
        return self.plain()

    def obj(self) -> dict:
        self.i += 1  # {
        out = {}
        while True:
            self.skip()
            if self.s[self.i] == "}":
                self.i += 1
                return out
            if self.s[self.i] == ",":
                self.i += 1
                continue
            if self.s[self.i] in "\"'":
                key = self.string()
            else:
                start = self.i
                while self.i < len(self.s) and (self.s[self.i].isalnum() or self.s[self.i] in "_$"):
                    self.i += 1
                key = self.s[start:self.i]
            self.skip()
            if self.i < len(self.s) and self.s[self.i] == ":":
                self.i += 1
                out[key] = self.value()
            else:  # 简写属性（不会出现在生成文件里，容错当 true）
                out[key] = True

    def arr(self) -> list:
        self.i += 1  # [
        out = []
        while True:
            self.skip()
            if self.s[self.i] == "]":
                self.i += 1
                return out
            if self.s[self.i] == ",":
                self.i += 1
                continue
            out.append(self.value())

    def string(self) -> str:
        quote = self.s[self.i]
        self.i += 1
        buf = []
        while self.i < len(self.s):
            c = self.s[self.i]
            if c == "\\":
                nxt = self.s[self.i + 1]
                buf.append({"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"', "'": "'", "`": "`"}.get(nxt, nxt))
                self.i += 2
                continue
            if c == quote:
                self.i += 1
                return "".join(buf)
            buf.append(c)
            self.i += 1
        return "".join(buf)

    def plain(self):
        start = self.i
        while self.i < len(self.s) and self.s[self.i] not in ",}]":
            self.i += 1
        raw = self.s[start:self.i].strip()
        if raw == "true":
            return True
        if raw == "false":
            return False
        if raw in ("null", "undefined"):
            return None
        try:
            return json.loads(raw)
        except ValueError:
            return raw


def block_after(text: str, name: str):
    """返回 `name = …` / `name: 类型 = …` 后面的字面量文本。"""
    match = re.search(r"\b" + re.escape(name) + r"\s*[:=]\s*", text)
    if not match:
        return None
    rest = text[match.end():]
    # 生成文件里带类型注解（`manifest: PluginManifest = {`），跳过 `类型 =` 这一段。
    annotation = re.match(r"[A-Za-z_$][\w$]*(\[\])?\s*=\s*", rest)
    return rest[annotation.end():] if annotation else rest


def load_plugin_meta(plugin_dir: str) -> dict:
    """读 `manifest.ts`，返回 `{id, manifest, features}`；缺失时抛 FileNotFoundError。"""
    path = os.path.join(plugin_dir, "manifest.ts")
    with open(path, encoding="utf-8") as handle:
        text = handle.read()

    id_match = re.search(r'export\s+const\s+id\s*=\s*["\']([^"\']+)["\']', text)
    if not id_match:
        raise ValueError(f"{path}: 找不到 `export const id`")

    manifest_src = block_after(text, "manifest")
    features_src = block_after(text, "features")
    if manifest_src is None or features_src is None:
        raise ValueError(f"{path}: 找不到 manifest / features")

    return {
        "id": id_match.group(1),
        "manifest": Reader(manifest_src).value(),
        "features": Reader(features_src).value(),
    }


if __name__ == "__main__":
    import sys

    root = sys.argv[1] if len(sys.argv) > 1 else "nsh-app/plugins"
    for entry in sorted(os.listdir(root)):
        directory = os.path.join(root, entry)
        if not os.path.isfile(os.path.join(directory, "manifest.ts")):
            continue
        meta = load_plugin_meta(directory)
        print(entry, "→", json.dumps(meta, ensure_ascii=False)[:120])
