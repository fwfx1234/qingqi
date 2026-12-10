// 启动器打分与排序：逐条对齐 GPUI 的 `Command::score` / `score_with_context` /
// `PluginManager::sort_commands`，避免以后调手感时两边走偏。
import { expect, test } from "nsh/test";
import {
  buildContext,
  detectKinds,
  recordUse,
  scoreCommand,
  scoreWithContext,
  sortCommands,
  type LauncherCommand,
  type MatchScore,
} from "./src/core/catalog";

function command(overrides: Partial<LauncherCommand>): LauncherCommand {
  return {
    id: "com.qingqi.test#open",
    pluginId: "com.qingqi.test",
    title: "标题",
    subtitle: "",
    keywords: [],
    prefixes: [],
    kind: "plugin",
    usageKey: "com.qingqi.test#open",
    mode: "inline",
    ...overrides,
  };
}

function scored(keyword: number, target: LauncherCommand, intent = 0): { score: MatchScore; command: LauncherCommand } {
  return { score: { keyword, intent }, command: target };
}

test("字面分梯度：标题 > 关键字 > 副标题", () => {
  const cmd = command({
    title: "JSON 解析",
    keywords: ["格式化", "jsonpath"],
    subtitle: "压缩与校验",
  });

  expect(scoreCommand(cmd, "json 解析")).toBe(120); // 标题完全相同
  expect(scoreCommand(cmd, "JSON")).toBe(105); // 标题前缀
  expect(scoreCommand(cmd, "解析")).toBe(90); // 标题包含
  expect(scoreCommand(cmd, "jsonpath")).toBe(100); // 关键字完全相同
  expect(scoreCommand(cmd, "path")).toBe(70); // 关键字包含
  expect(scoreCommand(cmd, "压缩")).toBe(45); // 副标题包含
  expect(scoreCommand(cmd, "完全不相关")).toBe(0);
});

test("显式前缀：单独命中 130，带正文时正文分 +80", () => {
  const safari = command({
    kind: "app",
    title: "Safari",
    subtitle: "com.apple.Safari",
    keywords: ["Safari", "/Applications/Safari.app"],
    prefixes: ["app", "open"],
    usageKey: "app:/Applications/Safari.app",
  });

  // 裸前缀会先去标题/关键字里找，命中路径里的 "app" 得 70（GPUI 同款）；
  // 前缀分支只在「前缀 + 空格 + 正文」时给正文分 +80。
  expect(scoreCommand(safari, "app")).toBe(70);
  expect(scoreCommand(safari, "app safari")).toBe(200); // 120 + 80
  expect(scoreCommand(safari, "open saf")).toBe(185); // 105 + 80
  expect(scoreCommand(safari, "app 不存在")).toBe(0);
});

test("上下文：输入类型给意图加成，前缀命中再加 240", () => {
  const parser = command({
    title: "JSON 解析",
    prefixes: ["json"],
    recommendMatchers: [{ kind: "json", weight: 1.2 }],
  });

  const plain = buildContext('{"a":1}', ["json"]);
  expect(detectKinds('{"a":1}')).toContain("json");
  const contextScore = scoreWithContext(parser, plain);
  expect(contextScore?.keyword).toBe(0); // 正文不是标题/关键字
  expect(contextScore?.intent).toBe(120); // 1.2 × 100

  const prefixed = buildContext('json {"a":1}', ["json"]);
  expect(prefixed.prefix).toBe("json");
  expect(prefixed.body).toBe('{"a":1}');
  expect(scoreWithContext(parser, prefixed)?.keyword).toBe(240);
});

test("排序：同分插件优先于应用，使用度可以翻盘", () => {
  const plugin = command({ id: "p", title: "系统设置", kind: "plugin", usageKey: "plugin-key" });
  const app = command({ id: "a", title: "系统设置", kind: "app", usageKey: "app:/Applications/System Settings.app" });

  // 零分默认页：插件（优先级 0）排在应用（优先级 2）前面。
  const zero = sortCommands([scored(0, app), scored(0, plugin)], new Map(), 0);
  expect(zero[0].kind).toBe("plugin");

  // 用过一次的应用拿到 +1.5，能压过零分插件。
  recordUse("app:/Applications/System Settings.app");
  const used = sortCommands([scored(0, app), scored(0, plugin)], new Map(), Date.now());
  expect(used[0].kind).toBe("app");

  // 字面分差距大时，使用度翻不动。
  const strong = sortCommands([scored(120, plugin), scored(0, app)], new Map(), Date.now());
  expect(strong[0].kind).toBe("plugin");
});

test("上下文识别：URL、图片路径与时间戳", () => {
  expect(detectKinds("https://example.com/a")).toEqual(["text", "url"]);
  expect(detectKinds("/tmp/shot.png")).toContain("image");
  expect(detectKinds("1700000000")).toContain("timestamp");
  expect(detectKinds("")).toEqual([]);
});
