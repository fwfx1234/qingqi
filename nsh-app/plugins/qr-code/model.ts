// 二维码模型：组合「历史」与「生成 / 识别」两个关注点，并收拢跨域动作与快捷键。
//
// 视图只依赖本文件的 `QrModel`，不直接碰 Storage / 剪贴板 / Rust 引擎。
import type { KeyEvent } from "nsh";
import type { PluginContext } from "../../src/sdk";
import { chordOf } from "../../src/ui/keys";
import { persistent } from "../../src/ui/state";
import { ID, type Tab } from "./types";
import { useHistory } from "./use-history";
import { useQr } from "./use-qr";

/** 二维码模型：在 `QrCode` 渲染期调用一次。 */
export function useQrCode(ctx?: PluginContext) {
  const tab = persistent<Tab>(ID, "tab", "generate");
  const history = useHistory(ctx?.qingqi);
  const qr = useQr({ ctx, tab, remember: history.remember });

  /** 历史删除属于跨域动作：数据在 use-history，提示文案在 use-qr。 */
  const forget = (index: number) => {
    history.forget(index);
    qr.notice.set("已删除一条历史");
  };

  /** 历史覆盖层的「返回」：回到生成页。 */
  const back = () => tab.set("generate");

  /** 全局快捷键：粘贴 / 生成识别 / 复制 / 打开 / 另存，映射与重构前一致。 */
  const onKey = (event: KeyEvent) => {
    const chord = chordOf(event);
    if (chord === "mod+v") void qr.paste();
    else if (chord === "mod+enter") {
      if (tab() === "scan") void qr.recognize();
      else void qr.generate();
    } else if (chord === "mod+shift+c") void qr.copyContent();
    else if (chord === "mod+c") void qr.copyContent();
    else if (chord === "mod+o") void qr.openLink();
    else if (chord === "mod+s") void qr.savePng();
  };

  return { tab, history, qr, forget, back, onKey };
}

/** 模型类型：视图与各面板按需接收。 */
export type QrModel = ReturnType<typeof useQrCode>;
