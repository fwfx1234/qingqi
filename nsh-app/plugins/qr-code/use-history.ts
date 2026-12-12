// 历史记录的持久化：首次加载、新增（去重）与删除。
//
// 只负责 history 这一份数据与 store 读写；「删除后提示什么」这类跨域文案
// 交给 model 组合，避免这里反向依赖生成 / 识别模型。
import { effect } from "nsh";
import type { Qingqi } from "../../src/sdk";
import { persistent } from "../../src/ui/state";
import { HISTORY_KEY, HISTORY_LIMIT, ID, type HistoryItem } from "./types";

/** 历史模型：在 `useQrCode` 里调用一次。 */
export function useHistory(qingqi?: Qingqi) {
  // 与其它字段一样用 persistent：插件窗口重建后历史仍是同一份 signal。
  const history = persistent<HistoryItem[]>(ID, "history", []);
  const loaded = persistent<boolean>(ID, "loaded", false);

  // 历史：首次渲染读一次，之后由各动作自己维护。
  effect(() => {
    if (!qingqi || loaded()) return;
    loaded.set(true);
    void qingqi.store.get<HistoryItem[]>(HISTORY_KEY).then((saved) => {
      if (Array.isArray(saved)) history.set(saved);
    });
  });

  /** 把当前内存里的历史写回 store（与首次加载用同一个键）。 */
  const persist = () => {
    void qingqi?.store.set(HISTORY_KEY, history());
  };

  /** 追加一条历史：同内容去重并置顶，总数不超过上限。 */
  const remember = (item: HistoryItem) => {
    history.update((list) => [item, ...list.filter((row) => row.text !== item.text)].slice(0, HISTORY_LIMIT));
    persist();
  };

  /** 按索引删除一条历史。 */
  const forget = (index: number) => {
    history.update((list) => list.filter((_, i) => i !== index));
    persist();
  };

  return { history, remember, forget };
}

/** 历史模型类型。 */
export type HistoryModel = ReturnType<typeof useHistory>;
