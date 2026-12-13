// 二维码唯一的状态与动作：内容变化 → 防抖生成矩阵，输入来自启动器内联框或窗口输入框。
//
// 编码在 Rust（`qingqi.media.qr.generate`），这里只负责把输入送过去、维护预览与提示。
import { effect, signal } from "nsh";
import type { PluginContext, QrMatrix } from "../../src/sdk";
import { EC, SAVE_SIZE } from "./types";

/** 输入后 90ms 再编码：连续打字只生成最后一版，看起来仍是实时的。 */
const DEBOUNCE_MS = 90;

/** 二维码模型：在 `QrCode` 渲染期调用一次。 */
export function useQr(ctx?: PluginContext) {
  const qingqi = ctx?.qingqi;
  const inline = Boolean(ctx?.inline);
  const content = signal(ctx?.inline?.input() || ctx?.input || "");
  const matrix = signal<QrMatrix | null>(null);
  const busy = signal(false);
  const notice = signal("");
  /** 生成序号：慢的旧请求回来时不能覆盖新内容的结果。 */
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const generate = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      seq += 1;
      matrix.set(null);
      busy.set(false);
      notice.set("");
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
      notice.set(String((error as { message?: string })?.message ?? error));
    } finally {
      if (token === seq) busy.set(false);
    }
  };

  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void generate();
    }, DEBOUNCE_MS);
  };

  /** 内容变化统一入口：清空时立刻撤掉旧码，其余排一次生成。 */
  const applyContent = (value: string) => {
    content.set(value);
    if (!value.trim()) {
      seq += 1;
      matrix.set(null);
      notice.set("");
      return;
    }
    schedule();
  };

  /** 窗口形态的输入框：改内容后立即排一次生成。 */
  const setContent = applyContent;

  // 内联形态：启动器顶栏的输入实时送进来；进入时若已带正文，直接生成第一版。
  effect(() => {
    const off = ctx?.inline?.onInput(applyContent);
    if (content().trim()) schedule();
    return () => {
      off?.();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
  });

  const rememberCopied = () => {
    notice.set("已复制");
  };

  /** 复制正文：二维码承载的就是这段文字。 */
  const copyContent = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("没有可复制的内容");
      return;
    }
    try {
      await qingqi.clipboard.writeText(text);
      rememberCopied();
    } catch (error) {
      notice.set(String((error as { message?: string })?.message ?? error));
    }
  };

  /** 另存 PNG：编码与写文件都在 Rust，成功后定位到文件。 */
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
      const saved = await qingqi.media.qr.savePng(text, target, { ec: EC, size: SAVE_SIZE, border: 4 });
      notice.set(`已保存 ${saved.size}×${saved.size}`);
      await qingqi.app.revealInFolder(saved.path);
    } catch (error) {
      notice.set(String((error as { message?: string })?.message ?? error));
    }
  };

  return { content, matrix, busy, notice, inline, setContent, generate, copyContent, savePng };
}

/** 二维码模型类型。 */
export type QrModel = ReturnType<typeof useQr>;
