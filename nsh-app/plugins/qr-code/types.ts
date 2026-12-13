// 二维码的纯类型与常量：只被 view / use-qr / canvas 引用，不碰 signal / IO。
import type { QrErrorCorrection } from "../../src/sdk";

/** 插件 id：持久状态的隔离键。 */
export const ID = "com.qingqi.qr-code";
/** 预览画布边长。 */
export const PREVIEW = 220;
/** 生成用的纠错等级：简化后不再暴露参数。 */
export const EC: QrErrorCorrection = "M";
/** 另存 PNG 的边长（像素）。 */
export const SAVE_SIZE = 512;
/** 二维码静区模块数。 */
export const BORDER = 4;
