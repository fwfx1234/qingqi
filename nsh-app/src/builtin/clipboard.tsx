// 内置插件：剪贴板核心（常驻监听 + 列表/预览双栏窗口）。
// 数据来自 SQLite（core/clipboard），图片落盘；置顶、删除、清空都作用于真实记录。
// 布局对齐设计稿 08：顶部筛选行（全部/文本/图片/链接/文件/置顶）+ 搜索框，
// 主体左列表 34% + 右预览 66%，底部状态栏。
// 键盘：↑↓ 选行、←→ 切分类（见下方 keymap）。
import { Image, Scroll, Text, View, computed, effect, keymap, signal } from "nsh";
import type { ViewRef } from "nsh";
import { Input } from "nsh/base";
import { definePlugin } from "../sdk";
import { clipVersion, clipReady, historyClear, historyCount, historyGet, historyPin, historyQuery, historyRemove, startClipboardWatcher, stopClipboardWatcher } from "../core/clipboard";
import { EmptyState, Segmented, SettingRow, StatusBar, TextButton, Toggle } from "../ui/Controls";
import { Icon, type IconName } from "../ui/Icon";
import { control } from "../ui/theme";
import { ConfirmDialog } from "../ui/States";
import { formatShortcut, patchPrefs, prefs } from "../core/prefs";
import type { ClipKind, ClipRecord } from "../sdk/types";

const FILTERS: { label: string; kind: ClipKind | "all" | "pinned" }[] = [
  { label: "全部", kind: "all" },
  { label: "文本", kind: "text" },
  { label: "图片", kind: "image" },
  { label: "链接", kind: "link" },
  { label: "文件", kind: "files" },
  { label: "置顶", kind: "pinned" },
];

/** 列表行句柄：键盘翻页时按选中下标 reveal，确保选中行始终滚进视口。 */
let rowRefs: (ViewRef | null)[] = [];

const ICON_FOR: Record<ClipKind, IconName> = {
  text: "clipboard",
  image: "image",
  files: "download",
  link: "api",
  code: "terminal",
};

/** 分类名：旧数据里的 `code` 不再单独分类，一律按文本展示。 */
function kindLabel(kind: ClipKind): string {
  return kind === "image" ? "图片" : kind === "files" ? "文件" : kind === "link" ? "链接" : "文本";
}

function timeLabel(at: number): string {
  const diff = Date.now() - at;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return `今天 ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function clipHint(record: ClipRecord): string {
  if (record.kind === "image") return `${record.content}  ·  已捕获截图`;
  if (record.kind === "files") return `${record.files?.length ?? 0} 个文件  ·  ${record.content}`;
  return record.content.replace(/\s+/g, " ");
}

export function ClipboardView() {
  const filter = signal<ClipKind | "all" | "pinned">("all");
  // 用「下标」而不是记录 id 作选中状态：初始 id 是 0，但列表首行 id 一般不是 0，
  // 旧逻辑第一次按 ↑↓ 时 findIndex 返回 -1，往下落在第 1 行（看起来没动）、
  // 往上跳到倒数第 2 行，这就是「第一次按键没选中第一个」的原因。
  const index = signal(0);
  const query = signal("");
  const notice = signal("");
  const confirmClear = signal(false);
  const settingsOpen = signal(false);

  // 结果做缓存：组件体只执行一次，visible 在一帧里被 selected / Each / 计数读多次，
  // 直接每次查 SQLite 会让首次按键明显卡顿。clipVersion 纳入依赖，新记录进来会重算。
  const visible = computed(() => {
    clipVersion();
    return historyQuery({ kind: filter(), text: query().trim() || undefined, limit: 500 });
  });

  const selected = (): ClipRecord | undefined => {
    const list = visible();
    return list[Math.min(index(), Math.max(0, list.length - 1))];
  };

  // 键盘：↑↓ 选行、←→ 切分类。
  // 搜索框 autoFocus，若按默认 when 把 ↑↓ 让给输入框，列表就永远动不了，
  // 所以选行用 when:"always" + overFocused，主动从输入框手里接管。
  effect(() => {
    const move = (delta: number) => {
      const n = visible().length;
      if (!n) return;
      index.update((i) => (i + delta + n) % n);
    };
    const off = keymap.bind(
      { up: () => move(-1), down: () => move(1) },
      { scope: "window", when: "always", overFocused: true }
    );
    return () => off();
  });

  // 键盘翻页时列表跟着滚：按当前下标取行句柄，别缓存单行（会停在旧行）。
  effect(() => {
    const list = visible();
    rowRefs[Math.min(index(), Math.max(0, list.length - 1))]?.reveal({
      vertical: "nearest",
      animated: false,
    });
  });

  // ←→ 切分类：只在搜索词为空时接管，否则输入框还要用左右键移光标。
  effect(() => {
    if (query().trim()) return;
    const cycle = (delta: number) => {
      const at = FILTERS.findIndex((item) => item.kind === filter());
      const next = FILTERS[(at + delta + FILTERS.length) % FILTERS.length];
      filter.set(next.kind);
      index.set(0);
    };
    const off = keymap.bind(
      { left: () => cycle(-1), right: () => cycle(1) },
      { scope: "window", when: "always" }
    );
    return () => off();
  });

  const togglePin = () => {
    const record = selected();
    if (!record) return;
    historyPin(record.id, !record.pinned);
    notice.set(record.pinned ? "已取消置顶" : "已置顶");
  };

  const remove = () => {
    const record = selected();
    if (!record) return;
    historyRemove(record.id);
    index.set(0);
    notice.set("已删除记录");
  };

  const clear = () => {
    const removed = historyClear(true);
    index.set(0);
    confirmClear.set(false);
    notice.set(`已清空 ${removed} 条未置顶记录`);
  };

  return (
    <View class="flex-1 flex-col">
      {/* 筛选行：紧凑标签 + 计数，右侧搜索框与设置 */}
      <View class="flex-row items-center gap-3 border-b border-border px-4 py-2">
        <Each of={FILTERS} key={(item) => item.kind}>
          {(item) => (
            <Text
              class="whitespace-nowrap text-[11.5px]"
              classList={{
                "font-semibold text-foreground": filter() === item().kind,
                "text-ink-3": filter() !== item().kind,
              }}
              onPress={() => {
                filter.set(item().kind);
                index.set(0);
              }}
            >
              {item().label} {historyCount(item().kind)}
            </Text>
          )}
        </Each>
        <View class="flex-1" />
        <Input
          value={query()}
          onChange={({ value }) => query.set(value)}
          placeholder="搜索历史内容"
          class="w-56 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11.5px] text-foreground"
        />
        <TextButton label="设置" tone="muted" onPress={() => settingsOpen.update((open) => !open)} />
      </View>

      <View class="flex-1 flex-row overflow-hidden">
        {/* 左：列表 34% */}
        <View class="w-[34%] flex-col border-r border-border">
          <Scroll class="flex-1 px-2 py-2">
            <If when={visible().length === 0}>
              <EmptyState
                symbol="📋"
                title={clipReady() ? "还没有剪贴板记录" : "正在加载历史…"}
                hint="复制任意文本、图片或文件，历史会自动出现"
              />
            </If>
            <Each of={visible()} key={(record) => record.id}>
              {(record, i) => (
                <View
                  ref={(node) => { rowRefs[i()] = node; }}
                  class="mb-1 rounded-(--radius-control) border px-2.5 py-1.5"
                  classList={{
                    "border-input bg-card": i() === index(),
                    "border-transparent bg-transparent": i() !== index(),
                  }}
                  onPress={() => index.set(i())}
                >
                  <Text class="text-[11.5px] leading-4 text-foreground" style={{ numberOfLines: 1 }}>
                    {clipHint(record())}
                  </Text>
                  <View class="mt-0.5 flex-row items-center gap-1.5">
                    <Text class="text-[10px] text-ink-3">
                      {kindLabel(record().kind)} · {timeLabel(record().at)}
                    </Text>
                    <If when={record().pinned}>
                      <Text class="text-[10px] text-primary">· 已置顶</Text>
                    </If>
                  </View>
                </View>
              )}
            </Each>
          </Scroll>
        </View>

        {/* 右：预览 66% */}
        <View class="flex-1 flex-col px-4 py-3">
          <If when={selected()}>
            {(record) => (
              <>
                <View class="flex-row items-center gap-2">
                  <View class="flex-row items-center gap-1.5 rounded-(--radius-control) bg-accent px-2 py-1">
                    <Icon name={ICON_FOR[record().kind]} size={12} />
                    <Text class="text-[10.5px] text-accent-foreground">{kindLabel(record().kind)}</Text>
                  </View>
                  <View class="flex-1" />
                  <TextButton label={record().pinned ? "取消置顶" : "置顶"} tone="muted" onPress={togglePin} />
                  <TextButton label="删除" tone="danger" onPress={remove} />
                </View>

                <Scroll class="mt-3 flex-1">
                  <If when={Boolean(record().imagePath)}>
                    <View class="items-center rounded-(--radius-card) border border-border bg-card p-4">
                      <Image src={`file://${record().imagePath}`} style={{ width: 360, height: 220 }} />
                    </View>
                  </If>
                  <If when={!record().imagePath}>
                    <View class="rounded-(--radius-card) border border-border bg-card p-4">
                      <Text class="text-[13px] leading-6 text-foreground">{record().content}</Text>
                    </View>
                  </If>
                  <If when={record().files && record().files!.length > 0}>
                    <View class="mt-2 gap-1 rounded-(--radius-card) border border-border bg-card p-3">
                      <Each of={record().files ?? []} key={(path) => path}>
                        {(path) => <Text class="text-[11px] text-primary">{path()}</Text>}
                      </Each>
                    </View>
                  </If>
                  <Text class="mt-2 text-[10.5px] text-ink-3">
                    {record().kind === "image" ? "图片" : `${record().content.length} 字`} · 来源 {record().source} ·{" "}
                    {timeLabel(record().at)}
                  </Text>
                </Scroll>

              </>
            )}
          </If>
          <If when={!selected()}>
            <EmptyState symbol="→" title="选择左侧记录查看详情" />
          </If>
        </View>
      </View>

      <If when={settingsOpen()}>
        <View class="absolute right-5 top-14 z-10 w-[380px] gap-1 rounded-(--radius-panel) border border-border bg-card p-4 shadow-xl">
          <View class="flex-row items-center justify-between pb-2">
            <Text class="text-[13px] font-semibold text-foreground">剪贴板设置</Text>
            <Text class="text-[10px] text-ink-3">标题栏 · 设置 · 打开</Text>
          </View>

          <Text class="pb-1 pt-2 text-[10.5px] text-ink-3">采集内容</Text>
          <SettingRow label="文本">
            <Toggle checked={prefs().clipboardCaptureText} label="采集文本" onChange={(v) => patchPrefs({ clipboardCaptureText: v })} />
          </SettingRow>
          <SettingRow label="图片">
            <Toggle checked={prefs().clipboardCaptureImage} label="采集图片" onChange={(v) => patchPrefs({ clipboardCaptureImage: v })} />
          </SettingRow>
          <SettingRow label="文件" last>
            <Toggle checked={prefs().clipboardCaptureFiles} label="采集文件" onChange={(v) => patchPrefs({ clipboardCaptureFiles: v })} />
          </SettingRow>

          <View class="gap-1 border-t border-border pt-3">
            <Text class="text-[11px] text-ink-2">文本长度上限</Text>
            <Segmented
              value={String(prefs().clipboardMaxLen)}
              options={[
                { value: "4096", label: "4k" },
                { value: "20480", label: "20k" },
                { value: "102400", label: "100k" },
              ]}
              onChange={(v) => patchPrefs({ clipboardMaxLen: Number(v) as 4096 | 20480 | 102400 })}
            />
            <Text class="text-[10px] text-ink-3">超出部分截断，正文预览显示省略标记</Text>
          </View>

          <View class="gap-1 border-t border-border pt-3">
            <Text class="text-[11px] text-ink-2">过滤规则</Text>
            <View class="rounded-(--radius-control) border border-border bg-background px-2 py-1.5">
              <Text class="font-mono text-[10.5px] text-ink-2">{(prefs().clipboardFilterRules ?? []).join("\n") || "（无）"}</Text>
            </View>
            <View class="flex-row items-center justify-between">
              <Text class="text-[10px] text-ink-3">每行一条，或用 | 分隔 · 命中即跳过不记录</Text>
              <TextButton label="清空规则" tone="danger" onPress={() => patchPrefs({ clipboardFilterRules: [] })} />
            </View>
          </View>

          <View class="gap-1 border-t border-border pt-3">
            <Text class="text-[11px] text-ink-2">打开快捷键</Text>
            <View class="flex-row items-center gap-2">
              <View class="rounded-(--radius-control) border border-primary bg-card px-3 py-1.5">
                <Text class="text-[11px] text-foreground">{formatShortcut(prefs().clipboardKey)}</Text>
              </View>
              <View class={control.button} onPress={() => notice.set("快捷键已保存，立即生效")}>
                <Text class="text-[11px] text-primary-foreground">保存快捷键</Text>
              </View>
            </View>
            <Text class="text-[10px] text-ink-3">点输入框后直接按组合键即可重新绑定</Text>
          </View>

          <View class="flex-row items-center justify-between border-t border-border pt-3">
            <Text class="text-[10px] text-ink-3">{historyCount("all")} 条记录  ·  占用 {(historyCount("all") * 0.05).toFixed(1)} MB</Text>
            <TextButton label="清空全部历史" tone="danger" onPress={() => { settingsOpen.set(false); confirmClear.set(true); }} />
          </View>
        </View>
      </If>

      <StatusBar
        left={`已加载 ${historyCount("all")} 条  ·  当前：${FILTERS.find((item) => item.kind === filter())?.label ?? "全部"}  ·  ←→ 切换分类`}
        right={<Text class="text-[10px] text-ink-3">{notice() || "采集 文本 / 图片 / 文件  ·  上限 20k  ·  Alt+V"}</Text>}
      />

      <ConfirmDialog
        open={confirmClear()}
        title="清空剪贴板历史？"
        body={`未置顶的 ${historyCount("all") - historyCount("pinned")} 条会被删除，置顶的 ${historyCount("pinned")} 条保留，此操作不可撤销。`}
        confirmLabel="清空"
        danger
        onConfirm={clear}
        onCancel={() => confirmClear.set(false)}
      />
    </View>
  );
}

export default definePlugin({
  id: "com.qingqi.clipboard",
  manifest: {
    name: "剪贴板",
    description: "搜索、固定与批量清理文本 / 图片 / 链接",
    icon: "clipboard",
    keywords: ["剪贴板", "历史", "clipboard", "粘贴"],
    prefixes: ["cb"],
    type: "jsx",
    form: "window",
    // 对齐 GPUI 剪贴板插件 manifest.background = true：
    // 采监听在宿主启动时开启，关掉窗口 / 隐藏启动器都不影响。
    background: true,
    window: { width: 1100, height: 720, minWidth: 820, minHeight: 540, multiple: false, idleTimeoutSecs: 300 },
    restore: "windows",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "剪贴板历史",
        description: "搜索、置顶与回写剪贴板",
        keywords: ["剪贴板", "历史", "粘贴"],
        cmds: ["cb", "剪贴板", "clipboard"],
        recommendMatchers: [{ kind: "text", weight: 0.3 }],
      },
    ],
  },
  startBackground() {
    startClipboardWatcher();
  },
  stopBackground() {
    stopClipboardWatcher();
  },
  render() {
    return <ClipboardView />;
  },
});
