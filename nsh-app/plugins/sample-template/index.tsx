// 示例模板插件：不写 JSX，只声明 list 模式与数据回调（design 28.3）。
import { definePlugin } from "../../src/sdk/define";
import { id, manifest, features } from "./manifest";
import type { Qingqi } from "../../src/sdk/types";

let api: Qingqi;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export default definePlugin({
  id,
  manifest,
  contributes: { features },
  activate(ctx) { api = ctx.qingqi; },
  template: {
    convert: {
      mode: "list",
      async enter(action) {
        const raw = action.payload.trim();
        if (!raw) {
          return [{ title: "等待输入", description: "输入秒 / 毫秒时间戳，或 2026-12-07 12:00 这样的日期" }];
        }
        const numeric = Number(raw);
        const ms = Number.isFinite(numeric)
          ? raw.length === 10
            ? numeric * 1000
            : numeric
          : Date.parse(raw);
        if (!Number.isFinite(ms)) {
          return [{ title: "无法识别", description: "输入秒 / 毫秒时间戳，或 2026-12-07 12:00 这样的日期" }];
        }
        const date = new Date(ms);
        const local = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
        return [
          { title: String(Math.floor(ms / 1000)), description: "秒级时间戳" },
          { title: String(ms), description: "毫秒级时间戳" },
          { title: date.toISOString(), description: "ISO 8601 (UTC)" },
          { title: local, description: "本地时间" },
        ];
      },
      async select(_action, item) {
        await api.clipboard.writeText(item.title);
      },
    },
  },
});
