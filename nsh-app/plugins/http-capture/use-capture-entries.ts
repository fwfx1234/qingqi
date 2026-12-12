// 抓包记录关注点：列表数据、筛选 / 布局 / 选中、复制 cURL 与 HAR 导出。
//
// 只管理「已捕获的请求」；代理启停在 use-capture-proxy，规则与重放在 use-capture-rules。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { CaptureEntry, Qingqi } from "../../src/sdk/types";
import { headerLines } from "../../src/ui/format";
import { harOf, matchesHost, matchesKind } from "./format";

/** 记录模型：在 `useCapture` 里调用一次。 */
export function useCaptureEntries(qingqi: Qingqi, notice: Signal<string>) {
  const entries = signal<CaptureEntry[]>([]);
  const selectedId = signal(0);
  const filter = signal("all");
  const hostFilter = signal("");
  const detailTab = signal("request");
  /** 请求列表形态（设计稿 s24）：树状按域名聚合，列表按时间平铺。 */
  const layout = signal<"tree" | "list">("tree");
  /** 折叠的域名。 */
  const collapsed = signal<string[]>([]);

  /** 只拉列表；状态、挂起队列与规则由 model 的 refresh 统一编排。 */
  const refresh = async () => {
    const list = await qingqi.engines.capture.list();
    if (list.length !== entries().length) entries.set(list);
  };

  /** 当前过滤后的记录（Host 过滤 + 分类过滤）。 */
  const visible = () => {
    const host = hostFilter().trim().toLowerCase();
    return entries().filter((entry) => matchesHost(entry, host) && matchesKind(entry, filter()));
  };

  const current = (): CaptureEntry | undefined => {
    const list = visible();
    return list.find((entry) => entry.id === selectedId()) ?? list[0];
  };

  /**
   * 按域名聚合（设计稿 s24）：保持抓包顺序，组头计数即该域名过滤后的条数。
   * 聚合只做展示分组，不改变 `visible()` 的顺序与选中逻辑。
   */
  const groups = (): { host: string; items: CaptureEntry[] }[] => {
    const order: string[] = [];
    const map = new Map<string, CaptureEntry[]>();
    for (const entry of visible()) {
      const bucket = map.get(entry.host);
      if (bucket) bucket.push(entry);
      else {
        map.set(entry.host, [entry]);
        order.push(entry.host);
      }
    }
    return order.map((host) => ({ host, items: map.get(host) ?? [] }));
  };

  const toggleGroup = (host: string) => {
    collapsed.update((list) => (list.includes(host) ? list.filter((item) => item !== host) : [...list, host]));
  };

  const isCollapsed = (host: string) => collapsed().includes(host);

  /** 树状 / 列表切换：两条路都只是「同一份 visible() 的两种排布」。 */
  const setLayout = (next: "tree" | "list") => {
    layout.set(next);
    notice.set(next === "tree" ? "按域名聚合" : "按抓包顺序平铺");
  };

  const countOf = (kind: string) => entries().filter((entry) => matchesKind(entry, kind)).length;

  const copyCurl = async () => {
    const entry = current();
    if (!entry) return;
    const url = `${entry.scheme}://${entry.host}${entry.path}`;
    const command = `curl -X ${entry.method} '${url}'`;
    await qingqi.clipboard.writeText(command);
    notice.set("已复制 cURL");
  };

  const exportHar = async () => {
    const list = entries();
    if (!list.length) {
      notice.set("没有可导出的记录");
      return;
    }
    try {
      const dir = (await qingqi.app.paths()).downloads;
      await qingqi.fs.mkdir(dir);
      const target = `${dir}/qingqi-capture-${Date.now()}.har`;
      await qingqi.fs.write(target, JSON.stringify(harOf(list), null, 2));
      notice.set(`已导出 ${target}`);
    } catch (error) {
      notice.set(`导出失败：${String(error)}`);
    }
  };

  const clear = async () => {
    await qingqi.engines.capture.clear();
    entries.set([]);
    selectedId.set(0);
    notice.set("已清空记录");
  };

  return {
    entries,
    selectedId,
    filter,
    hostFilter,
    detailTab,
    layout,
    collapsed,
    refresh,
    visible,
    current,
    groups,
    toggleGroup,
    isCollapsed,
    setLayout,
    countOf,
    copyCurl,
    exportHar,
    clear,
  };
}

/** 记录模型类型。 */
export type CaptureEntriesModel = ReturnType<typeof useCaptureEntries>;
