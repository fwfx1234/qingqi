// 二维码矩阵绘制：纯绘制函数，只依赖入参与 Canvas 2D 上下文。
//
// 不读 signal、不碰 Storage，返回值可以直接交给 `<Canvas draw={...}>`。
import type { CanvasRenderingContext2D } from "nsh";
import { PREVIEW } from "./types";

/**
 * 把 `qr::generate` 返回的模块矩阵画到预览画布上。
 *
 * 静区按模块数取整像素，避免格子落在半像素上发虚。
 *
 * @param rows 每行由 `"0"` / `"1"` 组成的模块矩阵。
 * @param border 静区模块数。
 * @returns Canvas 的 draw 回调。
 */
export function drawMatrix(rows: string[], border: number): (cx: CanvasRenderingContext2D) => void {
  return (cx: CanvasRenderingContext2D) => {
    const quiet = Math.max(0, border);
    const modules = rows.length + quiet * 2;
    const cell = Math.max(1, Math.floor(PREVIEW / Math.max(1, modules)));
    const side = cell * modules;
    const offset = Math.floor((PREVIEW - side) / 2);
    cx.fillStyle = "#FFFFFF";
    cx.fillRect(0, 0, PREVIEW, PREVIEW);
    cx.fillStyle = "#1A1A1A";
    for (let y = 0; y < rows.length; y += 1) {
      for (let x = 0; x < rows[y].length; x += 1) {
        if (rows[y][x] === "1") {
          cx.fillRect(offset + (x + quiet) * cell, offset + (y + quiet) * cell, cell, cell);
        }
      }
    }
  };
}
