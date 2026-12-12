// cURL 导入流程：剪贴板预填 → Rust 解析 → 预览 → 转成集合里的一条接口。
//
// 解析本身在 Rust（`Curl.parse`）；这里只做弹层状态与「解析结果 → Request」的映射。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { ParsedCurl, Qingqi } from "../../src/sdk/types";
import type { KV, Request } from "./types";
import type { WorkspaceModel } from "./use-workspace";

/** 把 URL 查询串拆成键值对（保留禁用状态由调用方决定）。 */
function paramsOf(url: string): { base: string; params: KV[] } {
  const [base, query = ""] = url.split("?", 2);
  const params = query
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const [key, value = ""] = pair.split("=", 2);
      return { key: decodeURIComponent(key), value: decodeURIComponent(value), enabled: true };
    });
  return { base, params };
}

/** Basic 鉴权的 `user:pass` 拆成两个字段。 */
function basicCredentials(raw: string): { username: string; password: string } {
  const value = raw.replace(/^Basic\s+/i, "");
  const decoded = (() => {
    try {
      return value.includes(":") ? value : atob(value);
    } catch {
      return value;
    }
  })();
  const [username, password = ""] = decoded.split(":", 2);
  return { username, password };
}

/** cURL 导入模型：在 `useApiDebugger` 里调用一次。 */
export function useCurlImport(
  qingqi: Qingqi,
  notice: Signal<string>,
  workspace: WorkspaceModel,
  afterImport: () => void
) {
  const open = signal(false);
  const text = signal("");
  const parsed = signal<ParsedCurl | null>(null);
  const error = signal("");

  /** 打开弹层：剪贴板里是 cURL 时直接预填，省掉一次粘贴。 */
  const openDialog = async () => {
    open.set(true);
    parsed.set(null);
    error.set("");
    if (!text()) {
      const clip = await qingqi.clipboard.readText().catch(() => "");
      if (clip.trim().toLowerCase().startsWith("curl")) text.set(clip.trim());
    }
  };

  const closeDialog = () => {
    open.set(false);
    error.set("");
  };

  const parse = async () => {
    if (!text().trim()) {
      error.set("先粘贴一条 cURL 命令");
      parsed.set(null);
      return;
    }
    try {
      parsed.set(await qingqi.engines.api.parseCurl(text()));
      error.set("");
    } catch (cause) {
      parsed.set(null);
      error.set((cause as Error)?.message ?? String(cause));
    }
  };

  /** 解析结果 → Request：查询串进参数、鉴权头还原成鉴权面板字段。 */
  const importIntoCollection = () => {
    const result = parsed();
    if (!result) return;

    const { base, params } = paramsOf(result.url);
    const headers: KV[] = result.headers
      .filter((header) => !/^(authorization|cookie)$/i.test(header.key))
      .map((header) => ({ key: header.key, value: header.value, enabled: true }));
    const request: Request = {
      id: `r${Date.now()}`,
      name: `${result.method} ${result.path.split("?")[0]}`,
      group: "cURL 导入",
      method: result.method,
      url: base,
      params,
      headers,
      body: result.body,
      authMode: result.authType,
      token: result.authType === "bearer" ? result.authValue : "",
      username: "",
      password: "",
    };
    if (result.authType === "basic" && result.authValue) {
      const { username, password } = basicCredentials(result.authValue);
      request.username = username;
      request.password = password;
    }

    workspace.requests.update((list) => [...list, request]);
    workspace.selectById(request.id);
    workspace.save();
    afterImport();
    open.set(false);
    text.set("");
    parsed.set(null);
    notice.set(`已导入 ${request.method} ${request.name.replace(`${result.method} `, "")}`);
  };

  return {
    open,
    text,
    parsed,
    error,
    openDialog,
    closeDialog,
    parse,
    importIntoCollection,
  };
}

/** cURL 导入模型类型。 */
export type CurlImportModel = ReturnType<typeof useCurlImport>;
