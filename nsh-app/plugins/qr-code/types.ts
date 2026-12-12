// 二维码的纯类型、常量与展示用格式化函数。
//
// 这里不碰 signal / Storage / Rust，视图与模型都可以直接引用，便于单测。
import type { QrErrorCorrection } from "../../src/sdk";

/** 三个页签：生成 / 识别 / 历史。 */
export type Tab = "generate" | "scan" | "history";

/** 插件 id：持久状态的隔离键。 */
export const ID = "com.qingqi.qr-code";
/** 历史记录的共用键：生成态与识别态写同一份，设计稿里明确「共用」。 */
export const HISTORY_KEY = "qingqi.qr.history.v1";
/** 历史条数上限（设计稿状态栏「历史 ≤30」）。 */
export const HISTORY_LIMIT = 30;
/** 预览画布边长（设计稿 180×180）。 */
export const PREVIEW = 180;

/** 一条历史记录：内容、生成参数与来源。 */
export interface HistoryItem {
  /** 二维码承载的内容。 */
  text: string;
  /** 生成时的纠错等级。 */
  ec: QrErrorCorrection;
  /** 生成时的图片边长。 */
  size: number;
  /** 生成时的静区模块数。 */
  border: number;
  /** 生成时间（毫秒时间戳）。 */
  at: number;
  /** 来源：生成还是识别。 */
  from: "generate" | "scan";
}
