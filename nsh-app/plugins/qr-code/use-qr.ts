// 二维码唯一的状态与动作：同一界面里实时生成、从剪贴板图片识别、共用一份历史记录。
//
// 编码 / 解码 / PNG 落盘全部在 Rust（`qingqi.media.qr.*`），这里只把输入送过去、
// 维护预览 / 提示 / 历史。界面不暴露纠错等级等参数，固定用 `EC`。
import { effect, signal } from "nsh";
import type { PluginContext, QrMatrix } from "../../src/sdk";
import { persistent } from "../../src/ui/state";
import {
  BORDER,
  EC,
  HISTORY_KEY,
  HISTORY_LIMIT,
  ID,
  SAVE_SIZE,
  type QrHistoryItem,
} from "./types";

/** 输入后 90ms 再编码：连续打字只生成最后一版，看起来仍是实时的。 */
const DEBOUNCE_MS = 90;

/** 统一取出错误信息，避免各分支各写一套。 */
function messageOf(error: unknown): string {
  return String((error as { message?: string })?.message ?? error);
}

/**
 * 二维码模型：在 `QrCode` 渲染期调用一次。
 *
 * 历史用 `persistent` 让内联 / 窗口切换不丢，同时落一份到 `qingqi.store`
 * 供下次启动恢复；两者键值与旧版一致，升级后老记录仍在。
 */
export function useQr(ctx?: PluginContext) {
  const qingqi = ctx?.qingqi;
  const inline = Boolean(ctx?.inline);
  const content = persistent<string>(ID, "content", ctx?.inline?.input() || ctx?.input || "");
  const scanned = persistent<string>(ID, "scanned", "");
  const matrix = persistent<QrMatrix | null>(ID, "matrix", null);
  const notice = signal("");
  const busy = signal(false);
  const history = signal<QrHistoryItem[]>([]);
  /** 生成序号：慢的旧请求回来时不能覆盖新内容的结果。 */
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let historyLoaded = false;

  /** 历史落盘；生成 / 识别 / 删除都走这里。 */
  const persistHistory = () => {
    void qingqi?.store.set(HISTORY_KEY, history());
  };

  /** 追加一条历史：同文本去重并置顶，超过上限截断。 */
  const remember = (text: string, from: QrHistoryItem["from"]) => {
    const value = text.trim();
    if (!value) return;
    history.update((list) =>
      [{ text: value, at: Date.now(), from }, ...list.filter((row) => row.text !== value)].slice(0, HISTORY_LIMIT)
    );
    persistHistory();
  };

  /** 首次渲染恢复一次历史。 */
  effect(() => {
    if (!qingqi || historyLoaded) return;
    historyLoaded = true;
    void qingqi.store.get<QrHistoryItem[]>(HISTORY_KEY).then((saved) => {
      if (Array.isArray(saved)) history.set(saved.slice(0, HISTORY_LIMIT));
    });
  });

  /** 真正调用 Rust 编码；空内容直接撤掉旧码。 */
  const generate = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      seq += 1;
      matrix.set(null);
      busy.set(false);
      return;
    }
    const token = ++seq;
    busy.set(true);
    try {
      const next = await qingqi.media.qr.generate(text, EC);
      if (token !== seq) return;
      matrix.set(next);
      notice.set("已生成");
    } catch (error) {
      if (token !== seq) return;
      matrix.set(null);
      notice.set(messageOf(error));
    } finally {
      if (token === seq) busy.set(false);
    }
  };

  /** 排一次防抖编码；连续输入只留最后一版。 */
  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void generate();
    }, DEBOUNCE_MS);
  };

  /**
   * 内容变化统一入口。识别结果会同时填入内容并生成对应二维码，
   * 因此生成 / 识别共用同一份预览与历史。
   */
  const applyContent = (value: string, from: QrHistoryItem["from"] = "generate", record = true) => {
    content.set(value);
    if (!value.trim()) {
      seq += 1;
      matrix.set(null);
      notice.set("");
      return;
    }
    schedule();
    if (record) remember(value, from);
  };

  /** 窗口输入框：改内容即实时生成并记一条历史。 */
  const setContent = (value: string) => applyContent(value, "generate");

  /** 从给定图片源识别二维码（data URL / base64 / 本地路径均可）。 */
  const recognize = async (source: string) => {
    if (!qingqi) return;
    busy.set(true);
    try {
      const text = await qingqi.media.qr.decode(source);
      scanned.set(text);
      applyContent(text, "scan");
      notice.set("已识别图片中的二维码");
    } catch (error) {
      notice.set(`识别失败：${messageOf(error)}`);
    } finally {
      busy.set(false);
    }
  };

  /**
   * 自动读取系统剪贴板：有图片直接识别，否则有文本就当生成内容。
   * 进入界面时自动调用一次，无需用户手动点粘贴。
   */
  const pasteClipboard = async () => {
    if (!qingqi) return;
    try {
      const image = await qingqi.clipboard.readImage();
      if (image?.url) {
        await recognize(image.url);
        return;
      }
      const text = await qingqi.clipboard.readText();
      if (text && text.trim()) {
        scanned.set("");
        applyContent(text.trim(), "generate");
        notice.set("已粘贴剪贴板文本");
        return;
      }
      notice.set("剪贴板里没有图片或文本");
    } catch (error) {
      notice.set(`粘贴失败：${messageOf(error)}`);
    }
  };

  // 内联形态：启动器顶栏输入实时送进来；进入时自动读一次剪贴板。
  effect(() => {
    const off = ctx?.inline?.onInput((value) => applyContent(value, "generate", false));
    if (content().trim()) schedule();
    // 剪贴板自动识别只做一次；内联且已有输入时不覆盖用户正在打的字。
    if (!ctx?.inline?.input()?.trim()) void pasteClipboard();
    return () => {
      off?.();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
  });

  /** 复制当前内容（识别结果优先）。 */
  const copyContent = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("没有可复制的内容");
      return;
    }
    try {
      await qingqi.clipboard.writeText(text);
      notice.set("已复制");
    } catch (error) {
      notice.set(`复制失败：${messageOf(error)}`);
    }
  };

  /** 另存 PNG：编码与写文件都在 Rust。 */
  const savePng = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("请先输入内容");
      return;
    }
    try {
      const paths = await qingqi.app.paths();
      const target = `${paths.downloads}/qingqi-qr/qr-${Date.now()}.png`;
      const saved = await qingqi.media.qr.savePng(text, target, { ec: EC, size: SAVE_SIZE, border: BORDER });
      notice.set(`已保存 ${saved.size}×${saved.size}`);
      await qingqi.app.revealInFolder(saved.path);
    } catch (error) {
      notice.set(messageOf(error));
    }
  };

  /** 点击历史：把那条文本恢复到当前内容并重新生成。 */
  const restore = (item: QrHistoryItem) => {
    scanned.set(item.from === "scan" ? item.text : "");
    applyContent(item.text, item.from, false);
  };

  /** 删除一条历史。 */
  const forget = (index: number) => {
    history.update((list) => list.filter((_, i) => i !== index));
    persistHistory();
    notice.set("已删除一条记录");
  };

  return {
    content,
    scanned,
    matrix,
    busy,
    notice,
    history,
    inline,
    setContent,
    recognize,
    pasteClipboard,
    copyContent,
    savePng,
    restore,
    forget,
  };
}

/** 二维码模型类型。 */
export type QrModel = ReturnType<typeof useQr>;
