// 启动器的状态机：输入 → 搜索 → 分页 → 选中 → 执行，一套键盘模型贯穿。
//
// 结果列表与应用索引走旧版同一套逻辑：应用按 LIKE 预过滤、插件全量参与，
// 再交给唯一排序函数（使用度 → 种类 → 标题）；这里只管状态与动作，行渲染在视图组件里。
//
// 所有派生值都必须用 `computed`：nsh 的组件函数体只执行一次，把 `results()` 的
// 结果存进普通变量，后续目录 / 索引 / 使用度变化都不会重算。
import { Clipboard, computed, effect, openUrl, signal } from "nsh";
import type { InputRef, KeyEvent, ListRef } from "nsh";
import { currentWindow, focusedWindow } from "nsh/desktop";
import { launchApp, scanAppIndex } from "../../core/app-index";
import { detectInput, frecencyScore, usageTick } from "../../core/catalog";
import { searchResults } from "../../core/search";
import { closeInline, detachInline, inlineSession, invoke, setInlineInput } from "../../core/runtime";
import {
  clearExecutionFailure,
  executionFailure,
  failureClipboardText,
  openLogsDir,
} from "../../core/failures";

import {
  FREQUENT_PREFIX,
  LIST_PADDING_Y,
  NOTICE_MS,
  PAGE_SIZE,
  ROW_GAP,
  ROW_SIZE,
  itemFor,
  payloadFor,
  webRow,
  type AppAction,
  type Item,
} from "./items";
import { focusInputRef, registerAppHandlers, setInputRef } from "./registry";

export { dispatchAppAction, resetLauncherForShow } from "./registry";
// 兼容视图层既有导入：纯常量 / 行类型仍从 model 暴露。
export { ICON_SIZE, IDLE_HINT, ROW_SIZE, type Item } from "./items";

/**
 * 启动器模型：在 `Launcher` 的渲染期调用一次（signal / effect 必须落在当前作用域）。
 * @returns 信号、派生值与全部动作。
 */
export function useLauncher() {
  const win = currentWindow();
  const query = signal("");
  const selected = signal(0);
  const notice = signal("");
  /** Cmd+K 命令面板：忽略搜索词，展示全部命令（设计稿 16）。 */
  const commandPalette = signal(false);

  /** 轻提示计时器：连按 ⌘R 时后一条覆盖前一条，不叠加。 */
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * 显示一条状态提示，到时自动消失。
   * @param text 提示文本；空串立即清除。
   */
  const showNotice = (text: string) => {
    if (noticeTimer !== null) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    notice.set(text);
    if (!text) return;
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      notice.set("");
    }, NOTICE_MS);
  };

  /**
   * 搜索结果必须是响应式派生值：输入、插件目录、应用索引、使用度任一变化都要重算。
   *
   * 使用度存在普通 `Map` 里（`frecencyScore` 要保持纯函数可测），响应式系统盯不到，
   * 所以先读一次 `usageTick()` 建立依赖——否则首屏直接启动一个应用后输入没变，
   * 列表顺序会永远停在上一次渲染。
   */
  const results = computed(() => {
    void usageTick();
    const text = commandPalette() ? "" : query();
    const kind = detectInput(text).kind;
    const matched = searchResults(text);
    const rows: Item[] = matched.map(itemFor);

    if (!text.trim()) {
      // 首屏只排命令与应用：剪贴板最新一条不混进启动器列表，
      // 否则每次复制都会改变首屏顺序，用户按记忆选行会错位。
      // 「常用」只标注真正用过的条目；没用过的应用不该也叫常用。
      return {
        kind,
        count: rows.length,
        all: rows.map((row) =>
          row.kind === "launcher" &&
          row.hint &&
          row.command.usageKey &&
          frecencyScore(row.command.usageKey) > 0
            ? { ...row, hint: `${FREQUENT_PREFIX}${row.hint}` }
            : row
        ),
      };
    }

    // 没有命令命中时给一行联网搜索兜底：计数取实际行数，状态栏才不会出现「共 0 项」。
    const all: Item[] = rows.length ? rows : [webRow(text.trim())];
    return { kind, count: all.length, all };
  });
  /** 输入类型标签：跟着结果一起派生，不再用 effect 回写信号（那会晚一帧）。 */
  const kindLabel = computed(() => results().kind);
  /** 本次查询命中的条数：列表只渲染一屏，计数仍报全量。 */
  const resultCount = computed(() => results().count);

  /** 当前已渲染的行数：滚动到底 / 键盘走到末尾时按页追加，直到全部显示。 */
  const loaded = signal(PAGE_SIZE);
  /** 虚拟列表数据源：全量结果的前 loaded 条（列表本身只挂载视口附近的行）。 */
  const visible = computed(() => results().all.slice(0, loaded()));
  /** 还有未加载的行（最后一页恰好满时多显示一次「加载更多」，代价只是多一次滚动）。 */
  const hasMore = computed(() => results().all.length > loaded());
  /** 虚拟列表句柄：键盘导航按原生下标滚动，行是回收复用的，不缓存行句柄。 */
  let listRef: ListRef | null = null;
  /**
   * 视口首行下标与可见行数（软件跟踪，非信号）。
   * 方向键只在选中项越出可视区时才滚动列表——选中项在区内上下移动时列表保持不动，
   * 走到底边才向上滚一行（对齐 uTools / Raycast 的最小滚动手感）。
   */
  const view = { start: 0, count: 7 };
  /**
   * 滚轮把选中行带出视口时，`syncScrollFromList` 会把选中拉回视口首行。
   * 这是「跟随滚动」而不是键盘导航：下一次 `selected` effect 不能再滚列表，
   * 否则松手后会再滚一次，看起来就是列表闪一下、位置变了。
   * 存的是同步到的下标而不是布尔值：若期间选中又被别处改掉，effect 仍然正常工作。
   */
  let followScrollTo = -1;

  /** 按列表实际高度量可见行数：扣掉内容区内边距，否则会多算一行。 */
  const measureViewport = () => {
    void listRef?.measure().then((m) => {
      if (!m) return;
      const usable = Math.max(0, m.bounds.size.height - LIST_PADDING_Y * 2);
      view.count = Math.max(1, Math.floor((usable + ROW_GAP) / (ROW_SIZE + ROW_GAP)));
    });
  };

  /**
   * 窗口尺寸变化（主窗口可缩放）后重新量一次。
   * 只量挂载时那一次的话，放大缩小后「选中项是否越界」的判断就一直是旧值。
   */
  effect(() => {
    const off = win.on("boundsChange", measureViewport);
    return () => off();
  });

  /** 向下加载一页；滚动与键盘同时到末尾只加一次。 */
  const loadMore = () => {
    if (hasMore()) loaded.update((value) => value + PAGE_SIZE);
  };
  /** 换输入 / 命令面板 / 刷新后回到第一页并把列表滚回顶部。 */
  const resetPage = () => {
    loaded.set(PAGE_SIZE);
    view.start = 0;
    listRef?.scrollToOffset({ offset: 0, animated: false });
  };
  /**
   * 选中项越出可视区时才滚动：向下越过底边把列表顶上去一行，向上越过顶边同理。
   * 放在 effect 里而非 move 内，鼠标点击 / 删除等非键盘改选中也能统一处理。
   */
  effect(() => {
    const at = selected();
    if (at === followScrollTo) {
      // 选中是滚轮同步来的，已经落在视口内；这里的职责只是「键盘越界才滚」。
      followScrollTo = -1;
      return;
    }
    followScrollTo = -1;
    if (at < view.start) {
      view.start = at;
      listRef?.scrollToIndex({ index: at, viewPosition: 0, animated: false });
    } else if (at >= view.start + view.count) {
      view.start = at - view.count + 1;
      listRef?.scrollToIndex({ index: view.start, viewPosition: 0, animated: false });
    }
  });
  /**
   * 结果集收缩（应用索引分页替换、插件卸载）时把选中夹回最后一行。
   * 不夹的话正在选中的行会越界：高亮消失、回车空转。
   */
  effect(() => {
    const last = visible().length - 1;
    selected.update((value) => (value > last ? Math.max(0, last) : value));
  });

  const activate = async (item: Item | undefined, asWindow: boolean) => {
    if (!item) return;
    showNotice("");
    if (item.kind === "launcher") {
      const command = item.command;
      if (command.kind === "app") {
        // Rust 侧 open + 使用度记录（对齐旧版 AppCatalog::launch）。
        try {
          launchApp(command.path ?? "");
        } catch {
          showNotice("无法打开该应用");
          return;
        }
        resetForShow();
        win.hide();
        return;
      }
      // 独立窗口形态（插件自身 form=window，或用户按 ⌥↵）：开窗后把启动器藏起来，
      // 焦点与视觉都落到插件窗口，符合 uTools/Raycast「开窗即退」的体验；内联形态
      // 画布就在启动器里，保持显示。
      const opensWindow = asWindow || command.mode === "window";
      // 输入剥掉命令前缀再交给插件：`json {...}` 的正文只有 `{...}`。
      invoke(
        command.pluginId,
        command.featureId ?? "open",
        payloadFor(command, query()),
        asWindow ? "window" : undefined
      );
      // 内联画布的输入框要清空，否则回到启动器时残留上次的搜索词。
      query.set("");
      selected.set(0);
      resetPage();
      if (opensWindow) win.hide();
      return;
    }
    await openUrl(`https://www.bing.com/search?q=${encodeURIComponent(item.query)}`).catch(() =>
      showNotice("无法打开浏览器")
    );
    resetForShow();
    win.hide();
  };

  const move = (delta: number) => {
    const n = visible().length;
    if (!n) return;
    // 滚轮把选中行滚出视口后，下一次方向键先落回视口内再移动。
    // 直接基于旧下标移动会把列表猛地拽回原来那一行。
    const last = n - 1;
    let at = selected();
    if (at < view.start) at = view.start;
    else if (at >= view.start + view.count) at = Math.min(last, view.start + view.count - 1);
    const next = (at + delta + n) % n;
    selected.set(next);
    // 滚动交给上面的 effect：只有选中项越出可视区才滚，区内移动列表保持静止。
    // 键盘走到已加载末尾时补一页，和滚动到底的效果一致。
    if (delta > 0 && next >= n - 3) loadMore();
  };

  const focusInput = () => focusInputRef();

  // 统一的动作处理：全局 keymap 与 Input.onKeyDown 共用，确保焦点在插件/列表时也能响应。
  const runAction = (action: AppAction) => {
    if (action === "focus") {
      focusInput();
      return;
    }
    // 内联态下结果列表被画布盖住：⌘K / ⌘R 改的是看不见的状态，直接忽略。
    if (inlineSession() && (action === "palette" || action === "refresh")) return;
    // 内联画布里键盘归插件：↑↓ 在插件自己的列表里移动，回车是插件自己的提交。
    // 启动器只在 Esc（收画布）、⌘↵（分离窗口）上介入。
    if (
      inlineSession() &&
      (action === "up" || action === "down" || action === "activate" || action === "activateWindow")
    ) {
      return;
    }
    if (action === "up") {
      move(-1);
      return;
    }
    if (action === "down") {
      move(1);
      return;
    }
    if (action === "activate" || action === "activateWindow") {
      // 错误态下回车 = 重试那条失败的命令（设计稿 19）。
      const failure = executionFailure();
      if (failure) {
        failure.retry();
        commandPalette.set(false);
        return;
      }
      // 焦点在列表行 / 其它视图时，↑↓ 仍能选、回车仍能打开。
      void activate(visible()[selected()], action === "activateWindow");
      commandPalette.set(false);
      return;
    }
    if (action === "detach") {
      // ⌘↵：内联画布拆成独立窗口。绑在全局 keymap，焦点离开输入框也有效。
      if (inlineSession()) detachInline();
      return;
    }
    if (action === "escape") {
      // Esc 逐层回退（设计稿 16）：内联画布 → 命令面板/搜索词 → 关闭启动器。
      // 若聚焦的是独立插件窗口，Esc 关闭那个窗口而不是启动器。
      const focused = focusedWindow();
      if (focused && focused.id !== "main") {
        focused.close();
        return;
      }
      if (inlineSession()) {
        closeInline();
        return;
      }
      if (commandPalette()) {
        commandPalette.set(false);
        resetPage();
        return;
      }
      if (query()) {
        query.set("");
        selected.set(0);
        resetPage();
        focusInput();
        return;
      }
      win.hide();
      return;
    }
    if (action === "palette") {
      commandPalette.update((v) => !v);
      selected.set(0);
      resetPage();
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
      showNotice("目录与应用索引已刷新");
      query.set("");
      commandPalette.set(false);
      selected.set(0);
      resetPage();
      focusInput();
      return;
    }
    // 错误态（设计稿 19）：⇧⌘C 复制详情 / ⌘O 打开日志。没有错误时按了也不做事。
    if (action === "copyError") {
      const failure = executionFailure();
      if (!failure) return;
      void Clipboard.writeText(failureClipboardText(failure));
      showNotice("已复制错误详情");
      return;
    }
    if (action === "openLogs") {
      const failure = executionFailure();
      if (!failure) return;
      void openLogsDir(failure);
    }
  };

  /**
   * 复位到刚打开的样子。主窗口隐藏后重新唤起时由 appshell 调，
   * 否则上次的搜索词 / 高亮行 / 提示会残留到下一次。
   */
  const resetForShow = () => {
    query.set("");
    selected.set(0);
    commandPalette.set(false);
    showNotice("");
    clearExecutionFailure();
    resetPage();
  };

  // 注册到模块级：appshell 用 keymap 绑定全局按键后调用这里。
  effect(() => registerAppHandlers(runAction, resetForShow));

  const onKey = (e: KeyEvent) => {
    const mod = e.modifiers;
    const primary = mod.platform; // ⌘ on macOS
    // 全局键（Esc / ⌘K / ⌘, / ⌘R / ⌘↵）统一由 appshell 的 keymap 处理（when:always，
    // 任何焦点都能触发）。这里不再兜底，否则输入框聚焦时两条路会各触发一次，
    // 导致 Esc 连退两层（清空搜索词 + 关窗）。
    // 输入框只负责 `/` 聚焦：↑↓/↵ 统一交给 keymap（when:"always"
    // + overFocused），否则输入框聚焦时两条路各触发一次，选中项会跳两格。
    if (e.key === "/" && !primary && !mod.alt && !query().startsWith("http")) {
      focusInput();
    }
  };

  /** 输入变化：重置选中与分页、退出错误态、同步给内联插件。 */
  const setQuery = (value: string) => {
    query.set(value);
    selected.set(0);
    commandPalette.set(false);
    resetPage();
    // 重新搜索即退出错误态（与旧版一致：错误条只在「刚失败那次」存在）。
    clearExecutionFailure();
    if (inlineSession()) setInlineInput(value);
  };

  /** 输入框挂载：存句柄供 ⌘K / `/` 聚焦。 */
  const attachInput = (ref: InputRef) => {
    setInputRef(ref);
  };

  /** List 挂载：存句柄并量一次视口能放几行（含 gap、扣内边距）。 */
  const attachList = (node: ListRef) => {
    listRef = node;
    measureViewport();
  };

  /**
   * 鼠标滚轮 / 触控板滚动后同步视口首行，避免方向键基于过期下标误判。
   * 选中行被滚出视口时只把高亮拉回视口首行，**不**再触发「越界才滚」effect：
   * 滚动已经结束，再滚一次会让列表回弹。方向键的落位在 `move` 里处理。
   * 内部读列表句柄，调用方只负责在 onScrollEnd 时喊一声。
   */
  const syncScrollFromList = () => {
    void listRef?.measureScrollPosition().then((pos) => {
      if (!pos) return;
      const last = Math.max(0, visible().length - 1);
      const start = Math.min(Math.max(0, pos.index), last);
      view.start = start;
      const at = selected();
      if ((at < start || at > start + view.count - 1) && at !== start) {
        followScrollTo = start;
        selected.set(start);
      }
    });
  };

  return {
    query,
    selected,
    notice,
    kindLabel,
    resultCount,
    commandPalette,
    results,
    visible,
    hasMore,
    attachInput,
    attachList,
    syncScrollFromList,
    setQuery,
    loadMore,
    resetPage,
    resetForShow,
    activate,
    move,
    focusInput,
    runAction,
    onKey,
  };
}

/** 模型类型：视图组件按需接收，避免到处传裸信号。 */
export type LauncherModel = ReturnType<typeof useLauncher>;
