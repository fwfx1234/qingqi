// 剪贴板窗口的状态机：分类 / 搜索 / 选中 / 分页 / 置顶 / 删除 / 清空。
//
// 数据全部来自 SQLite（core/clipboard），视图只读信号与动作。
import { Clipboard, computed, effect, keymap, signal } from "nsh";
import { readFile } from "fs/promises";
import type { ListRef } from "nsh";
import {
  clipVersion,
  historyClear,
  historyCount,
  historyPin,
  historyQuery,
  historyRemove,
  markSeen,
} from "../../core/clipboard";
import { bytesToBase64 } from "../../sdk/bytes";
import type { ClipKind, ClipRecord, PluginContext } from "../../sdk/types";
import { FILTERS, PAGE_SIZE } from "./format";

/**
 * 剪贴板模型：在 `ClipboardView` 渲染期调用一次。
 * @param ctx 插件上下文：回车复制后用它关闭当前窗口。
 * @returns 信号、派生值与动作。
 */
export function useClipboard(ctx?: PluginContext) {
  const filter = signal<ClipKind | "all" | "pinned">("all");
  // 用「下标」而不是记录 id 作选中状态：初始 id 是 0，但列表首行 id 一般不是 0，
  // 旧逻辑第一次按 ↑↓ 时 findIndex 返回 -1，往下落在第 1 行（看起来没动）、
  // 往上跳到倒数第 2 行，这就是「第一次按键没选中第一个」的原因。
  const index = signal(0);
  const query = signal("");
  const notice = signal("");
  const confirmClear = signal(false);
  const settingsOpen = signal(false);
  /** 已加载条数：滚动到底或键盘走到末尾时加一页。 */
  const loaded = signal(PAGE_SIZE);
  /** 虚拟列表句柄：键盘移动用原生 scrollToIndex，行是回收复用的，不能缓存行句柄。 */
  let listRef: ListRef | null = null;
  /** 双击会先收到一次 clickCount=1，再收到 clickCount=2；只允许第二次真正写剪贴板。 */
  let copying = false;
  /** 部分后端不上报 clickCount，用时间戳兜底判定同一行的双击。 */
  const DOUBLE_PRESS_MS = 450;
  let lastPress = { at: 0, index: -1 };
  /**
   * 视口首行下标与可见行数（软件跟踪）。方向键只在选中项越出可视区时才滚动，
   * 区内上下移动列表保持静止，走到底边才滚一行；鼠标滚轮滚动后由 onScrollEnd 校正。
   */
  const view = { start: 0, count: 10 };

  // 结果做缓存：组件体只执行一次，visible 在一帧里被 selected / List / 计数读多次，
  // 直接每次查 SQLite 会让首次按键明显卡顿。clipVersion 纳入依赖，新记录进来会重算。
  const visible = computed(() => {
    clipVersion();
    return historyQuery({ kind: filter(), text: query().trim() || undefined, limit: loaded() });
  });
  /** 本页已满说明后面可能还有记录（最后一页恰好满时多加载一次，代价只有一次查询）。 */
  const hasMore = computed(() => visible().length >= loaded());

  /** 向下加载一页；重复触发（滚动 + 键盘同时到末尾）只加一次。 */
  const loadMore = () => {
    if (!hasMore()) return;
    loaded.update((value) => value + PAGE_SIZE);
  };

  /** 换分类 / 改搜索词都回到第一页，否则会接着上一筛选的页码查。 */
  const resetPage = () => {
    loaded.set(PAGE_SIZE);
    view.start = 0;
    index.set(0);
    listRef?.scrollToOffset({ offset: 0, animated: false });
  };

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
      const next = (index() + delta + n) % n;
      index.set(next);
      if (delta > 0 && next >= n - 3) loadMore();
    };
    const off = keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        // 回车 = 选中即复制并隐藏窗口，和 uTools 的「选中即用」一致。
        enter: () => void copySelected(),
      },
      { scope: "window", when: "always", overFocused: true }
    );
    return () => off();
  });

  // 只在选中项越出可视区时才滚动：向下越过底边把列表顶上去，向上越过顶边同理。
  // 放在 effect 里，鼠标点击 / 删除等非键盘改选中也能统一处理。
  effect(() => {
    const at = Math.min(index(), Math.max(0, visible().length - 1));
    if (at < view.start) {
      view.start = at;
      listRef?.scrollToIndex({ index: at, viewPosition: 0, animated: false });
    } else if (at >= view.start + view.count) {
      view.start = at - view.count + 1;
      listRef?.scrollToIndex({ index: view.start, viewPosition: 0, animated: false });
    }
  });

  // ←→ 切分类：只在搜索词为空时接管，否则输入框还要用左右键移光标。
  effect(() => {
    if (query().trim()) return;
    const cycle = (delta: number) => {
      const at = FILTERS.findIndex((item) => item.kind === filter());
      const next = FILTERS[(at + delta + FILTERS.length) % FILTERS.length];
      filter.set(next.kind);
      resetPage();
    };
    const off = keymap.bind(
      { left: () => cycle(-1), right: () => cycle(1) },
      { scope: "window", when: "always" }
    );
    return () => off();
  });

  const setFilter = (kind: ClipKind | "all" | "pinned") => {
    filter.set(kind);
    resetPage();
  };

  const setQuery = (value: string) => {
    query.set(value);
    resetPage();
  };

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

  /**
   * 把指定记录写回系统剪贴板并关窗（回车 / 双击共用）。
   *
   * 文本 / 链接 / 文件复制正文；图片优先写回图片。写失败时保留窗口并提示，
   * 不假装成功，也不吞掉用户的选中。传入具体记录而不是读 `selected()`，
   * 是为了双击时复制的就是被双击那一行，不受信号更新时序影响。
   *
   * @param record 要复制的记录；列表为空时什么都不做。
   */
  async function copyRecord(record: ClipRecord | undefined): Promise<void> {
    // 设置浮层 / 确认框打开时不抢用户的操作；连续触发只写一次。
    if (copying || settingsOpen() || confirmClear() || !record) return;
    copying = true;
    try {
      const text = record.files?.length ? record.files.join("\n") : record.content;
      if (record.imagePath) {
        // writeImage 只收 data URL 或 readImage 给过的 url，裸 file:// 路径不认。
        // 图片落盘固定为 PNG（见 core/clipboard::persistImage），读回字节转 data URL。
        const bytes = await readFile(record.imagePath);
        await Clipboard.writeImage(`data:image/png;base64,${bytesToBase64(bytes)}`);
      } else {
        await Clipboard.writeText(text);
        // 通知采集器这条是自己写回去的，别又记一遍。
        markSeen(text);
      }
      notice.set("已复制");
      ctx?.window?.close();
    } catch (error) {
      notice.set(`复制失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      copying = false;
    }
  }

  /** 回车：复制当前选中行并关窗。 */
  function copySelected(): Promise<void> {
    return copyRecord(selected());
  }

  /**
   * 列表行的点击处理：单击只选中，同一行短时间内第二次点击即复制并关窗。
   * 平台给了 clickCount 时由视图层直接触发复制，这里兜住 clickCount 恒为 1 的后端。
   *
   * @param at 被点击的行下标。
   * @param record 被点击行的记录。
   */
  function tapRow(at: number, record: ClipRecord): void {
    index.set(at);
    const now = Date.now();
    const isDouble = lastPress.index === at && now - lastPress.at <= DOUBLE_PRESS_MS;
    lastPress = { at: now, index: at };
    if (isDouble) void copyRecord(record);
  }

  const clear = () => {
    const removed = historyClear(true);
    index.set(0);
    confirmClear.set(false);
    notice.set(`已清空 ${removed} 条未置顶记录`);
  };

  /** List 挂载：存句柄并量一次视口能放几行。 */
  const attachList = (node: ListRef) => {
    listRef = node;
    void node.measure().then((m) => {
      if (m) view.count = Math.max(1, Math.round(m.bounds.size.height / 54));
    });
  };

  /** 滚轮滚动后同步视口首行，避免方向键基于过期位置把列表猛拽回去。 */
  const syncScrollFromList = () => {
    void listRef?.measureScrollPosition().then((pos) => {
      if (pos) view.start = pos.index;
    });
  };

  return {
    filter,
    index,
    query,
    notice,
    confirmClear,
    settingsOpen,
    visible,
    hasMore,
    selected,
    setFilter,
    setQuery,
    loadMore,
    resetPage,
    togglePin,
    remove,
    copySelected,
    copyRecord,
    tapRow,
    clear,
    attachList,
    syncScrollFromList,
  };
}

/** 模型类型：视图组件按需接收。 */
export type ClipboardModel = ReturnType<typeof useClipboard>;

/** 当前分类的中文名（状态栏用）。 */
export function filterLabel(model: ClipboardModel): string {
  return FILTERS.find((item) => item.kind === model.filter())?.label ?? "全部";
}

export { historyCount, clipVersion };
