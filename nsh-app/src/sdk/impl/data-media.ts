// 数据处理与媒体工厂：data / media / clipboard。
import { Clipboard } from "nsh";
import { Host, Image, Json, Qr } from "qingqi-native";
import type { CompressedImage, ImageCompressOptions, Qingqi } from "../types";
import { asHostError, hostError } from "../errors";
import { paths } from "../../core/paths";
import {
  capture as captureClipboard,
  historyAdd,
  historyClear,
  historyCount,
  historyGet,
  historyPin,
  historyQuery,
  historyRemove,
  markSeen,
  onChange as onClipboardHistoryChange,
} from "../../core/clipboard";
import { jsonRun, guessFormat, unwrap } from "./shared";

type Cleanups = (() => void)[];

export function createDataApi(): Qingqi["data"] {
  return {
    json: {
      format: (input) => jsonRun(input, "", "format"),
      compact: (input) => jsonRun(input, "", "compact"),
      validate: (input) => {
        const result = Json.process(input, "", "validate");
        if (!result.error) return { valid: true };
        return {
          valid: false,
          error: {
            message: result.error.message,
            line: result.error.line,
            column: result.error.column,
            phase: result.error.phase,
          },
        };
      },
      query: (input, query) => jsonRun(input, query, "query"),
      run: (input, query, mode) => {
        const result = Json.process(input, query, mode);
        return {
          output: result.output,
          matches: result.matches,
          status: result.status,
          stats: result.stats
            ? {
                charCount: result.stats.charCount,
                lineCount: result.stats.lineCount,
                kind: result.stats.kind,
                size: result.stats.size,
                depth: result.stats.depth,
              }
            : undefined,
          error: result.error
            ? {
                message: result.error.message,
                line: result.error.line,
                column: result.error.column,
                phase: result.error.phase,
              }
            : undefined,
        };
      },
    },
    base64: {
      encode: (text) => unwrap<{ data: string }>(Host.base64Encode(text), "E_INTERNAL", "base64 编码").data,
      decode: (text) => unwrap<{ data: string }>(Host.base64Decode(text), "E_INTERNAL", "base64 解码").data,
    },
    timestamp: {
      now: () => Date.now(),
      parse: (value) => {
        const text = String(value);
        const numeric = unwrap<{ ms: number | null }>(Host.timestampParse(text), "E_INVALID", "解析时间戳");
        const ms = numeric.ms ?? Date.parse(text);
        if (!Number.isFinite(ms)) return null;
        return { ms, iso: new Date(ms).toISOString(), local: new Date(ms).toLocaleString() };
      },
    },
  };
}

export function createMediaApi(): Qingqi["media"] {
  return {
    image: {
      compress: async (data: string, opts?: ImageCompressOptions): Promise<CompressedImage> => {
        const result = Image.compress(
          data,
          opts?.format ?? "webp",
          opts?.quality ?? 80,
          opts?.keepAlpha ?? true,
          opts?.maxDimension ?? 0
        );
        if (result.error) throw hostError("E_INVALID", result.error);
        return {
          data: result.data,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
          originalBytes: result.originalBytes,
        };
      },
      compressFile: async (source, target, opts) => {
        const format = opts?.format ?? guessFormat(target);
        const result = Image.compressFile(
          source,
          target,
          format,
          opts?.quality ?? 80,
          opts?.keepAlpha ?? true,
          opts?.maxDimension ?? 0
        );
        if (result.error) throw hostError("E_INVALID", result.error);
        return {
          path: target,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
          originalBytes: result.originalBytes,
        };
      },
      probe: async (path) => {
        const result = Image.probe(path);
        if (result.error) throw hostError("E_NOT_FOUND", result.error);
        return { width: result.width, height: result.height, bytes: result.bytes, format: result.format };
      },
    },
    qr: {
      generate: async (text, ec = "M") => {
        const result = Qr.generate(text, ec);
        if (result.error) throw hostError("E_INVALID", result.error);
        return { size: result.size, rows: result.rows };
      },
      png: async (text, opts) => {
        const result = Qr.png(text, opts?.ec ?? "M", opts?.size ?? 320, opts?.border ?? 4);
        if (result.error) throw hostError("E_INVALID", result.error);
        return { data: `data:image/png;base64,${result.data}`, size: result.size };
      },
      decode: async (source) => {
        const looksLikePath = !source.startsWith("data:") && !/^[A-Za-z0-9+/=\s]+$/.test(source.slice(0, 64));
        const result = looksLikePath ? Qr.decodeFile(source) : Qr.decode(source);
        if (result.error) throw hostError("E_INVALID", result.error);
        return result.text;
      },
      savePng: async (text, path, opts) => {
        const result = Qr.savePng(text, opts?.ec ?? "M", opts?.size ?? 320, opts?.border ?? 4, path);
        if (result.error) throw hostError("E_PERMISSION", result.error);
        return { path, data: `data:image/png;base64,${result.data}`, size: result.size };
      },
    },
  };
}

export function createClipboardApi(cleanups: Cleanups): Qingqi["clipboard"] {
  return {
    readText: () => Clipboard.readText(),
    writeText: async (text) => {
      markSeen(text);
      try {
        await Clipboard.writeText(text);
      } catch (error) {
        throw asHostError(error, "E_PERMISSION", "写入系统剪贴板失败");
      }
    },
    readImage: async () => {
      const image = await Clipboard.readImage();
      return image ? { url: image.url, width: image.size.width, height: image.size.height } : null;
    },
    writeImage: (src) => Clipboard.writeImage(src),
    readFiles: async () =>
      (await Clipboard.readFiles()).map((url) => {
        try {
          return decodeURIComponent(url.replace(/^file:\/\//, ""));
        } catch {
          return url;
        }
      }),
    history: {
      query: async (opts) => historyQuery(opts),
      count: async (kind) => historyCount(kind),
      get: async (id) => historyGet(id),
      add: async (record) => historyAdd(record),
      pin: async (id, pinned) => historyPin(id, pinned),
      remove: async (id) => historyRemove(id),
      clear: async (opts) => historyClear(opts?.keepPinned ?? true),
      capture: async () => captureClipboard(),
      onChange: (cb) => {
        const dispose = onClipboardHistoryChange(cb);
        cleanups.push(dispose);
        return dispose;
      },
    },
  };
}

// paths 供宿主侧复用（历史导出路径保持兼容）。
export { paths };
