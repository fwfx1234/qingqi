// 启动器：输入 → 匹配 → 内联 / 开窗，一套键盘模型贯穿（设计稿 03 / 04 / 19）。
// 结果列表与应用索引走 GPUI 同一套逻辑：应用按 LIKE 预过滤、插件全量参与，
// 再交给唯一排序函数（使用度 → 种类 → 标题）；这里只负责行渲染与交互。
import { Image, Scroll, Text, View, computed, effect, openUrl, signal } from "nsh";
import type { KeyEvent, InputRef, ViewRef } from "nsh";
import { Input } from "nsh/base";
import { currentWindow, focusedWindow } from "nsh/desktop";
import { Icon, type IconName } from "../ui/Icon";
import { launchApp, loadAppIndex, scanAppIndex } from "../core/app-index";
import { detectInput, frequencyReady, type LauncherCommand } from "../core/catalog";
import { searchResults } from "../core/search";
import { inlineSession, closeInline, invoke, setInlineInput, detachInline } from "../core/runtime";
import {
  clearExecutionFailure,
  executionFailure,
  failureClipboardText,
  openLogsDir,
} from "../core/failures";
import { InlineCanvas } from "./InlineCanvas";
import { APP_VERSION } from "../core/version";
import { Clipboard } from "nsh";

type Item =
  | { kind: "launcher"; id: string; title: string; hint: string; command: LauncherCommand }
  | { kind: "web"; id: string; title: string; hint: string; query: string };

/** 默认页最多渲染 20 行（视口 8 行，其余靠滚动）：插件全在列表里，不会因裁剪被藏起来。 */
const DEFAULT_ROWS = 20;
/** 查询页渲染 12 行，其余靠滚动。 */
const RESULT_ROWS = 12;
/** GPUI `polish_default_results`：默认页非首行的副标题前缀。 */
const FREQUENT_PREFIX = "常用 · ";
/** 空输入时状态区的提示语（与 GPUI 初始 message 一致）。 */
const IDLE_HINT = "搜索功能或打开应用…";

/** 输入框句柄：Cmd+K / `/` 聚焦用（nsh 无 useRef，模块级单例即可）。 */
let inputRef: InputRef | null = null;
/**
 * 每一行的句柄，按列表下标存放（nsh 无 useRef，用模块级数组）。
 * 不能只存「当前选中行」：ref 回调只在挂载 / 卸载时执行，
 * 只给选中行赋值会让指针永远停在旧行，键盘往下翻时列表就不会滚。
 */
let rowRefs: (ViewRef | null)[] = [];

/** 应用级键盘模型：keymap 绑定的处理函数挂在这里，让 Esc / ↑↓ / ↵ 等在任何焦点下都能触发。 */
type AppAction = "escape" | "palette" | "settings" | "refresh" | "focus" | "copyError" | "openLogs" | "up" | "down" | "activate" | "activateWindow";
let appAction: ((action: AppAction) => void) | null = null;
export function dispatchAppAction(action: AppAction): void {
  appAction?.(action);
}

/** 命令转列表行：应用副标题给路径（GPUI 用 bundle id 参与打分，展示仍给路径）。 */
function itemFor(command: LauncherCommand): Item {
  const hint = command.kind === "app" ? `应用 · ${command.path ?? ""}` : command.subtitle;
  return { kind: "launcher", id: command.id, title: command.title, hint, command };
}

function iconNameOf(item: Item): IconName {
  if (item.kind !== "launcher") return "launcher";
  return (item.command.icon as IconName) ?? "launcher";
}

function iconSrcOf(item: Item): string | undefined {
  if (item.kind !== "launcher" || !item.command.iconPath) return undefined;
  // 本地绝对路径用 `file://`：`asset:` 只映射随包资源，运行期生成的图标会 404。
  return `file://${item.command.iconPath}`;
}

function typeLabel(item: Item): string {
  if (item.kind === "launcher") {
    if (item.command.kind === "app") return "应用";
    return item.command.mode === "window" ? "窗口" : "内联";
  }
  return "搜索";
}

export function Launcher() {
  const win = currentWindow();
  const query = signal("");
  const selected = signal(0);
  const notice = signal("");
  const kindLabel = signal("文本");
  /** 本次查询命中的总条数（列表只渲染一屏，计数仍报全量）。 */
  const resultCount = signal(0);
  /** Cmd+K 命令面板：忽略搜索词，展示全部命令（设计稿 16）。 */
  const commandPalette = signal(false);

  effect(() => {
    // 冷启动先读缓存，再后台探查（路径没变直接复用缓存，变了才重扫）。
    loadAppIndex();
    scanAppIndex();
  });


  /**
   * 搜索结果必须是响应式派生值：组件函数体只执行一次，若在这里把 `searchResults()`
   * 的结果存进普通变量，插件目录 / 应用索引随后加载完成也不会重算，启动器永远停在
   * 首次渲染的空列表。用 `computed` 包住，输入、目录、索引任一变化都会重算一次。
   * 计数与输入类型也随派生值一起更新，避免搜索跑两遍。
   */
  const results = computed(() => {
    const text = commandPalette() ? "" : query();
    const kind = detectInput(text).kind;
    const matched = searchResults(text);
    const rows: Item[] = matched.map(itemFor);
    if (!text.trim()) {
      // 首屏只排命令与应用：剪贴板最新一条不混进启动器列表，
      // 否则每次复制都会改变首屏顺序，用户按记忆选行会错位。
      return {
        kind,
        count: rows.length,
        list: rows
          .slice(0, DEFAULT_ROWS)
          .map((row) => (row.kind === "launcher" && row.hint ? { ...row, hint: `${FREQUENT_PREFIX}${row.hint}` } : row)),
      };
    }
    const list = rows.slice(0, RESULT_ROWS);
    if (!list.length) {
      list.push({
        kind: "web",
        id: "web-search",
        title: `联网搜索 “${text.trim()}”`,
        hint: "在默认浏览器中搜索",
        query: text.trim(),
      });
    }
    return { kind, count: matched.length, list };
  });
  effect(() => {
    const { kind, count } = results();
    kindLabel.set(kind);
    resultCount.set(count);
  });

  const activate = async (item: Item | undefined, asWindow: boolean) => {
    if (!item) return;
    notice.set("");
    if (item.kind === "launcher") {
      const command = item.command;
      if (command.kind === "app") {
        // Rust 侧 open + 使用度记录（对齐 GPUI AppCatalog::launch）。
        try {
          launchApp(command.path ?? "");
          win.hide();
        } catch {
          notice.set("无法打开该应用");
        }
        return;
      }
      invoke(command.pluginId, command.featureId ?? "open", query(), asWindow ? "window" : undefined);
      // 打开插件后（内联或独立窗口）都清空搜索词，回到启动器时是干净的输入框。
      query.set("");
      selected.set(0);
      return;
    }
    if (item.kind === "web") {
      await openUrl(`https://www.bing.com/search?q=${encodeURIComponent(item.query)}`).catch(() =>
        notice.set("无法打开浏览器")
      );
      win.hide();
    }
  };

  const move = (delta: number) => {
    const n = results().list.length;
    if (!n) return;
    selected.update((current) => (current + delta + n) % n);
  };

  // 键盘翻页时列表跟着滚：选中行永远在视口里，否则按了 ↑↓ 只看到高亮消失。
  // 取的是「当前下标对应的行句柄」，不是缓存的单行句柄（那个会停在旧行）。
  effect(() => {
    const index = selected();
    rowRefs[index]?.reveal({ vertical: "nearest", animated: false });
  });

  const focusInput = () => inputRef?.focus();

  // 统一的动作处理：全局 keymap 与 Input.onKeyDown 共用，确保焦点在插件/列表时也能响应。
  const runAction = (action: AppAction) => {
    if (action === "focus") { focusInput(); return; }
    // 内联画布里键盘归插件：↑↓ 在插件自己的列表里移动，回车是插件自己的提交。
    // 启动器只在 Esc（收画布）与 ⌘↵（分离窗口）上介入。
    if (inlineSession() && (action === "up" || action === "down" || action === "activate" || action === "activateWindow")) {
      return;
    }
    if (action === "up") { move(-1); return; }
    if (action === "down") { move(1); return; }
    if (action === "activate" || action === "activateWindow") {
      // 错误态下回车 = 重试那条失败的命令（设计稿 19）。
      const failure = executionFailure();
      if (failure) {
        failure.retry();
        commandPalette.set(false);
        return;
      }
      // 焦点在列表行 / 其它视图时，↑↓ 仍能选、回车仍能打开。
      void activate(results().list[selected()], action === "activateWindow");
      commandPalette.set(false);
      return;
    }
    if (action === "escape") {
      // Esc 逐层回退（设计稿 16）：内联画布 → 命令面板/搜索词 → 关闭启动器。
      // 若聚焦的是独立插件窗口，Esc 关闭那个窗口而不是启动器。
      const focused = focusedWindow();
      if (focused && focused.id !== "main") { focused.close(); return; }
      if (inlineSession()) { closeInline(); return; }
      if (commandPalette()) { commandPalette.set(false); return; }
      if (query()) { query.set(""); selected.set(0); focusInput(); return; }
      win.hide();
      return;
    }
    if (action === "palette") {
      commandPalette.update((v) => !v);
      selected.set(0);
      focusInput();
      return;
    }
    if (action === "settings") {
      win.hide();
      invoke("com.qingqi.settings", "open", "");
      return;
    }
    if (action === "refresh") {
      scanAppIndex(true);
      notice.set("目录与应用索引已刷新");
      query.set("");
      commandPalette.set(false);
      selected.set(0);
      focusInput();
      return;
    }
    // 错误态（设计稿 19）：⇧⌘C 复制详情 / ⌘O 打开日志。没有错误时按了也不做事。
    if (action === "copyError") {
      const failure = executionFailure();
      if (!failure) return;
      void Clipboard.writeText(failureClipboardText(failure));
      notice.set("已复制错误详情");
      return;
    }
    if (action === "openLogs") {
      const failure = executionFailure();
      if (!failure) return;
      void openLogsDir(failure);
    }
  };

  // 注册到模块级：App.tsx 用 keymap 绑定全局按键后调用这里。
  effect(() => {
    appAction = runAction;
    return () => { if (appAction === runAction) appAction = null; };
  });

  const onKey = (e: KeyEvent) => {
    const mod = e.modifiers;
    const primary = mod.platform; // ⌘ on macOS

    // 内联态：Esc 收起画布由全局 keymap 处理（避免双重触发）；⌘↵ 分离窗口。
    if (inlineSession()) {
      if (e.key === "Enter" && primary) detachInline();
      return;
    }

    // 全局键（Esc / ⌘K / ⌘, / ⌘R）统一由 App.tsx 的 keymap 处理（when:always，
    // 任何焦点都能触发）。这里不再兜底，否则输入框聚焦时两条路会各触发一次，
    // 导致 Esc 连退两层（清空搜索词 + 关窗）。
    // 输入框只负责 `/` 聚焦：↑↓/↵ 统一交给 App.tsx 的 keymap（when:"always"
    // + overFocused），否则输入框聚焦时两条路各触发一次，选中项会跳两格。
    if (e.key === "/" && !primary && !mod.alt && !query().startsWith("http")) {
      focusInput();
    }
  };


  return (
    <View class="flex-1 flex-col bg-transparent">
      <View class="h-[68px] shrink-0 flex-row items-center gap-3 border-b border-border px-5" desktop={{ windowDrag: true }}>
        <Icon name="launcher" size={18} />
        <Input
          testID="launcher-input"
          ref={(ref) => { inputRef = ref; }}
          value={query()}
          onChange={({ value }) => {
            query.set(value);
            selected.set(0);
            commandPalette.set(false);
            // 重新搜索即退出错误态（与 GPUI 一致：错误条只在「刚失败那次」存在）。
            clearExecutionFailure();
            if (inlineSession()) setInlineInput(value);
          }}
          onKeyDown={onKey}
          placeholder={commandPalette() ? "全部命令" : "输入命令或搜索"}
          autoFocus
          class="flex-1 border-0 bg-transparent text-[19px] font-semibold text-foreground"
        />
        <If when={Boolean(query())}>
          <View class="rounded-(--radius-control) bg-accent px-2 py-0.5">
            <Text class="text-[10.5px] text-accent-foreground">{kindLabel()}</Text>
          </View>
        </If>
        <Text
          class="text-[11px]"
          classList={{ "text-destructive": Boolean(executionFailure()), "text-ink-3": !executionFailure() }}
        >
          {executionFailure()
            ? "执行失败"
            : inlineSession()
              ? "内联"
              : query().trim()
                ? `共 ${resultCount()} 项`
                : IDLE_HINT}
        </Text>
        <View class="rounded-(--radius-control) bg-muted px-2 py-1">
          <Text class="text-[11px] text-ink-3">esc</Text>
        </View>
      </View>

      <If when={Boolean(notice())}>
        <View class="border-b border-border px-5 py-1.5">
          <Text class="text-[11px] text-destructive">{notice()}</Text>
        </View>
      </If>

      <If when={Boolean(inlineSession())}>
        <InlineCanvas session={inlineSession() ?? { pluginId: "", featureId: "", input: "" }} />
      </If>

      <If when={!inlineSession()}>
        <Scroll class="max-h-[500px] flex-1 px-2.5 py-2.5">
          <If when={results().list.length === 0}>
            <View class="items-center gap-2 py-16">
              <Text class="text-[15px] font-medium text-foreground">没有匹配结果</Text>
              <Text class="text-[12px] text-ink-3">换一个关键词，或回车联网搜索</Text>
            </View>
          </If>
          <View class="gap-1">
            <Each of={results().list} key={(item) => item.id}>
              {(item, index) => (
                // 每一行都登记句柄；键盘移动时按选中下标取，避免停在最初那一行。
                <View
                  ref={(node) => { rowRefs[index()] = node; }}
                  class="h-[60px] flex-row items-stretch overflow-hidden rounded-(--radius-card) border"
                  classList={{
                    "border-border bg-card": index() === selected(),
                    "border-transparent bg-transparent": index() !== selected(),
                  }}
                  onPress={() => void activate(item(), false)}
                  onMouseEnter={() => selected.set(index())}
                >
                  <View
                    class="w-[3px] shrink-0"
                    classList={{
                      "bg-primary": index() === selected(),
                      "bg-transparent": index() !== selected(),
                    }}
                  />
                  <View class="flex-1 flex-row items-center gap-3 px-3">
                    <If when={Boolean(iconSrcOf(item()))}>
                      <Image src={iconSrcOf(item()) ?? ""} style={{ width: 18, height: 18 }} />
                    </If>
                    <If when={!iconSrcOf(item())}>
                      <Icon name={iconNameOf(item())} size={18} />
                    </If>
                    <View class="flex-1 gap-0.5">
                      <Text class="text-[14px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
                        {item().title}
                      </Text>
                      <Text class="text-[11.5px] text-ink-3" style={{ numberOfLines: 1 }}>
                        {item().hint}
                      </Text>
                    </View>
                    <View class="rounded-(--radius-control) bg-muted px-2 py-0.5">
                      <Text class="text-[10.5px] text-ink-3">{typeLabel(item())}</Text>
                    </View>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </Scroll>

        {/* 执行错误条（设计稿 19）：保留列表，在下方就地展开原因与三个动作。 */}
        <If when={Boolean(executionFailure())}>
          <View
            testID="execution-error"
            class="mx-2.5 mb-2 shrink-0 gap-1 rounded-(--radius-card) border-l-2 border-destructive bg-destructive/[0.08] px-3 py-2"
          >
            <Text class="text-[12px] leading-[17px] font-semibold text-destructive">
              {executionFailure()?.subject ?? ""} 执行失败
            </Text>
            <Text class="text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 2 }}>
              {executionFailure()?.reason ?? ""}
            </Text>
            <Text class="text-[10.5px] leading-[15px] text-ink-3">详情已写入日志</Text>
            {/* 设计稿 19：三个动作属于错误条本身，不是状态栏；状态栏只留说明。 */}
            <View class="mt-1 flex-row items-center gap-4">
              <Text
                testID="error-retry"
                class="text-[10.5px] text-primary"
                onPress={() => executionFailure()?.retry()}
              >
                ↵ 重试
              </Text>
              <Text
                testID="error-copy"
                class="text-[10.5px] text-ink-3"
                onPress={() => runAction("copyError")}
              >
                ⇧⌘C 复制详情
              </Text>
              <Text
                testID="error-logs"
                class="text-[10.5px] text-ink-3"
                onPress={() => runAction("openLogs")}
              >
                ⌘O 打开日志
              </Text>
            </View>
          </View>
        </If>

        <View class="h-[36px] shrink-0 flex-row items-center gap-5 border-t border-border px-5">
          <If when={Boolean(executionFailure())}>
            <Text class="text-[10.5px] text-ink-3">错误就地展开，列表与其他条目保留</Text>
          </If>
          <If when={!executionFailure()}>
            <Text class="text-[10.5px] text-ink-3">↑↓ 选择</Text>
            <Text class="text-[10.5px] text-ink-3">↵ 打开</Text>
            <Text class="text-[10.5px] text-ink-3">⌥↵ 独立窗口</Text>
            <Text class="text-[10.5px] text-ink-3">⌘K 全部命令</Text>
          </If>
          <View class="flex-1" />
          <Text class="text-[10.5px] text-ink-3">
            {frequencyReady() ? `QINGQI ${APP_VERSION}` : "正在载入目录…"}
          </Text>
        </View>
      </If>
    </View>
  );
}
