// 二维码的纯类型与常量：只被 view / use-qr / canvas 引用，不碰 signal / IO。
import type { QrErrorCorrection } from "../../src/sdk";

/** 插件 id：持久状态的隔离键。 */
export const ID = "com.qingqi.qr-code";
/** 预览画布边长。 */
export const PREVIEW = 220;
/** 生成用的纠错等级：界面不暴露参数，固定一个稳妥值。 */
export const EC: QrErrorCorrection = "M";
/** 另存 PNG 的边长（像素）。 */
export const SAVE_SIZE = 512;
/** 二维码静区模块数。 */
export const BORDER = 4;
/** 历史记录的持久化键（生成与识别共用同一份）。 */
export const HISTORY_KEY = "qingqi.qr.history.v1";
/** 历史条数上限。 */
export const HISTORY_LIMIT = 20;

/** 一条历史记录。 */
export interface QrHistoryItem {
  /** 二维码承载 / 识别出的文本。 */
  text: string;
  /** 记录时间（毫秒时间戳）。 */
  at: number;
  /** 来源：实时生成还是图片识别。 */
  from: "generate" | "scan";
}
