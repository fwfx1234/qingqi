// API 调试器的工作区状态：集合、当前接口、环境变量与本地持久化。
//
// 只负责「数据与数据操作」，不碰请求发送（use-sender）与 cURL 导入（use-curl-import）。
import { Storage, effect, signal } from "nsh";
import type { Signal } from "nsh";
import {
  DEFAULT_REQUESTS,
  KEY,
  METHODS,
  emptyRequest,
  type KV,
  type Request,
} from "./types";

const DEFAULT_VARS: KV[] = [
  { key: "base_url", value: "https://api.staging.shop.com/v1", enabled: true },
  { key: "token", value: "", enabled: true },
  { key: "page", value: "1", enabled: true },
];

/** 工作区模型：在 `useApiDebugger` 里调用一次。 */
export function useWorkspace(notice: Signal<string>) {
  const requests = signal<Request[]>(DEFAULT_REQUESTS);
  const selectedId = signal("r1");
  const filter = signal("");
  const envName = signal("staging");
  const vars = signal<KV[]>(DEFAULT_VARS);
  let loaded = false;

  const save = () => {
    Storage.setItem(KEY, JSON.stringify({ requests: requests(), vars: vars(), envName: envName() })).catch(() =>
      notice.set("保存失败")
    );
  };

  // 首帧从 Storage 恢复工作区；损坏的数据直接忽略，保留默认示例。
  effect(() => {
    if (loaded) return;
    loaded = true;
    Storage.getItem(KEY).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as { requests?: Request[]; vars?: KV[]; envName?: string };
        if (Array.isArray(saved.requests) && saved.requests.length) {
          requests.set(saved.requests);
          selectedId.set(saved.requests[0].id);
        }
        if (Array.isArray(saved.vars)) vars.set(saved.vars);
        if (typeof saved.envName === "string") envName.set(saved.envName);
      } catch {
        // 损坏的工作区忽略。
      }
    });
  });

  /** 当前选中的接口；删除最后一条等边界情况下回退到第一条。 */
  const current = (): Request => requests().find((r) => r.id === selectedId()) ?? requests()[0];

  const selectById = (id: string) => selectedId.set(id);

  const update = (patch: Partial<Request>) => {
    const id = selectedId();
    requests.update((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    save();
  };

  const updateParam = (index: number, patch: Partial<KV>) => {
    update({ params: current().params.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  };

  const updateHeader = (index: number, patch: Partial<KV>) => {
    update({ headers: current().headers.map((h, i) => (i === index ? { ...h, ...patch } : h)) });
  };

  const addParam = () => update({ params: [...current().params, { key: "", value: "", enabled: true }] });
  const removeParam = (index: number) =>
    update({ params: current().params.filter((_, i) => i !== index) });

  const addHeader = () => update({ headers: [...current().headers, { key: "", value: "", enabled: true }] });
  const removeHeader = (index: number) =>
    update({ headers: current().headers.filter((_, i) => i !== index) });

  const setVar = (index: number, patch: Partial<KV>) => {
    vars.update((list) => list.map((v, i) => (i === index ? { ...v, ...patch } : v)));
    save();
  };

  const addVar = () => {
    vars.update((list) => [...list, { key: "", value: "", enabled: true }]);
    save();
  };

  const removeVar = (index: number) => {
    vars.update((list) => list.filter((_, i) => i !== index));
    save();
  };

  const addRequest = () => {
    const request = emptyRequest(`r${Date.now()}`);
    requests.update((list) => [...list, request]);
    selectedId.set(request.id);
    save();
    notice.set("已新建接口");
    return request;
  };

  /** 删除当前接口；只剩一条时拒绝，避免工作区变成空列表。 */
  const removeRequest = () => {
    if (requests().length <= 1) {
      notice.set("至少保留一个接口");
      return;
    }
    const rest = requests().filter((r) => r.id !== selectedId());
    requests.set(rest);
    selectedId.set(rest[0].id);
    save();
    notice.set("已删除接口");
  };

  const cycleMethod = () => {
    const next = METHODS[(METHODS.indexOf(current().method) + 1) % METHODS.length];
    update({ method: next });
  };

  /** 按分组聚合，供左侧集合树渲染；筛选命中名称 / URL / 方法。 */
  const grouped = () => {
    const q = filter().trim().toLowerCase();
    const list = requests().filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.method.toLowerCase().includes(q)
    );
    const groups = [...new Set(list.map((r) => r.group))];
    return groups.map((group) => ({ group, items: list.filter((r) => r.group === group) }));
  };

  return {
    requests,
    selectedId,
    filter,
    envName,
    vars,
    current,
    selectById,
    update,
    updateParam,
    updateHeader,
    addParam,
    removeParam,
    addHeader,
    removeHeader,
    setVar,
    addVar,
    removeVar,
    addRequest,
    removeRequest,
    cycleMethod,
    grouped,
    save,
  };
}

/** 工作区模型类型。 */
export type WorkspaceModel = ReturnType<typeof useWorkspace>;
