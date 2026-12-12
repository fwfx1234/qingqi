// 二维码本身的状态与动作：内容、生成参数、矩阵、识别结果与剪贴板 / 落盘。
//
// 编码、PNG 落盘、图片解码全部在 Rust（`qr::generate` / `qr::save_png` /
// `qr::decode_file`），这里只负责把参数递过去、维护界面状态与提示。
import type { Signal } from "nsh";
import type { PluginContext, QrErrorCorrection, QrMatrix } from "../../src/sdk";
import { IMAGE_FILTER, pickInbox } from "../../src/ui/pick";
import { persistent } from "../../src/ui/state";
import { kindOf } from "./format";
import { ID, type HistoryItem, type Tab } from "./types";

/** 生成 / 识别模型：在 `useQrCode` 里调用一次。 */
export function useQr(props: {
  ctx?: PluginContext;
  /** 页签由 model 持有；识别 / 粘贴 / 恢复需要切页。 */
  tab: Signal<Tab>;
  /** 新增历史：由 use-history 提供。 */
  remember: (item: HistoryItem) => void;
}) {
  const { ctx, tab, remember } = props;
  const qingqi = ctx?.qingqi;

  // 持久化键与重构前逐字一致：窗口重建后内容、矩阵、提示都还在。
  const content = persistent<string>(ID, "content", "");
  const ec = persistent<QrErrorCorrection>(ID, "ec", "Q");
  const size = persistent<number>(ID, "size", 320);
  const border = persistent<number>(ID, "border", 4);
  const matrix = persistent<QrMatrix | null>(ID, "matrix", null);
  const scanned = persistent<string>(ID, "scanned", "");
  const notice = persistent<string>(ID, "notice", "");
  const busy = persistent<boolean>(ID, "busy", false);
  const elapsed = persistent<number>(ID, "elapsed", 0);
  const savedAt = persistent<number>(ID, "savedAt", 0);

  /** 生成矩阵：编码与统计全在 Rust，这里只记耗时与时间。 */
  const generate = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("请输入要生成的内容");
      return;
    }
    busy.set(true);
    const started = Date.now();
    try {
      const next = await qingqi.media.qr.generate(text, ec());
      matrix.set(next);
      elapsed.set(Date.now() - started);
      savedAt.set(Date.now());
      scanned.set("");
      remember({ text, ec: ec(), size: size(), border: border(), at: Date.now(), from: "generate" });
      notice.set("已生成");
      ctx?.setNote(`已生成 ${size()}×${size()} · ${((Date.now() - started) / 1000).toFixed(2)}s`);
    } catch (error) {
      matrix.set(null);
      notice.set(String((error as { message?: string })?.message ?? error));
    }
    busy.set(false);
  };

  /** 识别一张本地图片：选中的字节落到收件目录，解码交给 Rust。 */
  const recognize = async (path?: string) => {
    if (!qingqi) return;
    busy.set(true);
    try {
      let target = path ?? "";
      if (!target) {
        const picked = await pickInbox(qingqi, { filters: [IMAGE_FILTER], multiple: false });
        if (!picked.length) {
          notice.set("未选择图片");
          busy.set(false);
          return;
        }
        target = picked[0].path;
      }
      const text = await qingqi.media.qr.decode(target);
      scanned.set(text);
      content.set(text);
      matrix.set(null);
      tab.set("scan");
      remember({ text, ec: ec(), size: size(), border: border(), at: Date.now(), from: "scan" });
      notice.set("识别成功");
      ctx?.setNote(`已识别 · ${kindOf(text)}`);
    } catch (error) {
      scanned.set("");
      notice.set(String((error as { message?: string })?.message ?? error));
    }
    busy.set(false);
  };

  /** 粘贴：文本直接生成，图片直接识别 —— 这就是「自动判断」。 */
  const paste = async () => {
    if (!qingqi) return;
    try {
      const text = await qingqi.clipboard.readText();
      if (text && text.trim()) {
        content.set(text);
        tab.set("generate");
        await generate();
        return;
      }
      const image = await qingqi.clipboard.readImage();
      if (image?.url) {
        await recognize(image.url);
        return;
      }
      notice.set("剪贴板里没有文本或图片");
    } catch (error) {
      notice.set(`粘贴失败：${String((error as { message?: string })?.message ?? error)}`);
    }
  };

  /** 复制当前展示的内容（识别结果优先）。 */
  const copyContent = async () => {
    if (!qingqi) return;
    const text = scanned() || content();
    if (!text.trim()) {
      notice.set("没有可复制的内容");
      return;
    }
    await qingqi.clipboard.writeText(text);
    notice.set("已复制内容");
  };

  /** 在浏览器打开当前展示的链接。 */
  const openLink = async () => {
    if (!qingqi) return;
    const text = (scanned() || content()).trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      notice.set("内容不是可打开的链接");
      return;
    }
    await qingqi.app.openExternal(text);
    notice.set("已在浏览器打开");
  };

  /** 另存为 PNG：编码与写文件都在 Rust，成功后定位到文件。 */
  const savePng = async () => {
    if (!qingqi) return;
    const text = content().trim();
    if (!text) {
      notice.set("请先生成二维码");
      return;
    }
    try {
      const paths = await qingqi.app.paths();
      const target = `${paths.downloads}/qingqi-qr/qr-${Date.now()}.png`;
      const saved = await qingqi.media.qr.savePng(text, target, { ec: ec(), size: size(), border: border() });
      notice.set(`已保存 ${saved.size}×${saved.size}`);
      await qingqi.app.revealInFolder(saved.path);
    } catch (error) {
      notice.set(String((error as { message?: string })?.message ?? error));
    }
  };

  /** 从历史恢复生成参数并重新生成；generate 会再次 remember 置顶。 */
  const restore = async (item: HistoryItem) => {
    ec.set(item.ec);
    size.set(item.size);
    border.set(item.border);
    content.set(item.text);
    tab.set("generate");
    await generate();
  };

  /** 当前展示的内容：识别结果优先，否则用输入内容。 */
  const shown = (): string => scanned() || content();

  return {
    content, ec, size, border, matrix, scanned, busy, elapsed, savedAt, notice,
    generate, recognize, paste, copyContent, openLink, savePng, restore, shown,
  };
}

/** 生成 / 识别模型类型。 */
export type QrStateModel = ReturnType<typeof useQr>;
