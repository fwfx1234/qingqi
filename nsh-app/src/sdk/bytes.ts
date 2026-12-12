/**
 * 字节与 base64 的边界适配。
 *
 * nsh 的 module 边界只传字符串，Rust 侧 `Host.readBytes` / `Host.writeBytes`
 * 以 base64 交换字节，SDK 在这一层完成 `Uint8Array` 与 base64 的转换。
 * 这里是无状态的数据格式转换，不是业务能力——编解码的真源在
 * `ext/qingqi-core/src/host.rs`，文件读写仍全部由原生层完成。
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(128).fill(-1);
for (let index = 0; index < ALPHABET.length; index += 1) {
  LOOKUP[ALPHABET.charCodeAt(index)] = index;
}

/**
 * 把原始字节编码为 base64 字符串。
 *
 * @param bytes 要编码的字节数组。
 * @returns 标准 base64 文本（含 `=` 填充）。
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const third = index + 2 < bytes.length ? bytes[index + 2] : 0;
    const bits = (first << 16) | (second << 8) | third;
    out += ALPHABET[(bits >> 18) & 63] + ALPHABET[(bits >> 12) & 63];
    out += index + 1 < bytes.length ? ALPHABET[(bits >> 6) & 63] : "=";
    out += index + 2 < bytes.length ? ALPHABET[bits & 63] : "=";
  }
  return out;
}

/**
 * 把 base64 字符串解码为原始字节。
 *
 * 兼容空白与省略填充，但字符集非法或长度不可能时抛错，避免静默产生截断数据
 * （与 Rust 侧 `base64::STANDARD.decode` 的严格行为保持一致）。
 *
 * @param text base64 编码的文本。
 * @returns 解码后的字节数组。
 * @throws 输入含非 base64 字符，或去掉填充后长度模 4 余 1。
 */
export function bytesFromBase64(text: string): Uint8Array {
  const clean = text.replace(/[\s=]/g, "");
  if (clean.length % 4 === 1) {
    throw new Error("base64 长度非法：去掉填充后长度模 4 余 1");
  }
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let accumulator = 0;
  let bits = 0;
  let index = 0;
  for (const char of clean) {
    const code = char.charCodeAt(0);
    const value = code < 128 ? LOOKUP[code] : -1;
    if (value < 0) {
      throw new Error(`base64 含非法字符：${char}`);
    }
    accumulator = (accumulator << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (accumulator >> bits) & 0xff;
    }
  }
  return out;
}
