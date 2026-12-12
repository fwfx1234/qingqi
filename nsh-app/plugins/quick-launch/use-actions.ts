// 动作表模型：持久化、选中、搜索过滤与增删改。
//
// 只负责「动作数据」；运行状态与输出由 use-runner 持有，避免编辑表单和
// 进程生命周期缠在一起（例如运行中改名不应影响已经启动的进程）。
import { effect, signal } from "nsh";
import type { Signal } from "nsh";
import type { Qingqi } from "../../src/sdk/types";
import { ACTIONS_KEY, DEFAULT_ACTIONS, type Action } from "./types";

/** 动作模型：在 `useQuickLaunch` 里调用一次。 */
export function useActions(qingqi: Qingqi | undefined, notice: Signal<string>) {
  const actions = signal<Action[]>(DEFAULT_ACTIONS);
  const selected = signal("a1");
  const query = signal("");
  let loaded = false;

  const save = () => void qingqi?.store.set(ACTIONS_KEY, actions());

  // 首帧从宿主 store 恢复：只有非空数组才覆盖默认示例，空/损坏数据保留内置动作。
  effect(() => {
    if (!qingqi || loaded) return;
    loaded = true;
    void qingqi.store.get<Action[]>(ACTIONS_KEY).then((saved) => {
      if (Array.isArray(saved) && saved.length) {
        actions.set(saved);
        selected.set(saved[0].id);
      }
    });
  });

  /** 当前选中的动作；删除到空列表等边界情况下回退到第一条。 */
  const current = (): Action => actions().find((item) => item.id === selected()) ?? actions()[0];

  const select = (id: string) => selected.set(id);

  /** 把补丁合并进当前动作并立刻落盘，表单每敲一个字都会走到这里。 */
  const patch = (next: Partial<Action>) => {
    const id = selected();
    actions.update((list) => list.map((item) => (item.id === id ? { ...item, ...next } : item)));
    save();
  };

  /** 搜索命中名称 / 关键词 / 命令 / 类型，与设计稿的搜索范围一致。 */
  const visibleActions = () => {
    const needle = query().trim().toLowerCase();
    if (!needle) return actions();
    return actions().filter((item) =>
      [item.name, item.keywords, item.command, item.kind].some((field) => field.toLowerCase().includes(needle))
    );
  };

  const addAction = () => {
    const action: Action = {
      id: `a${Date.now()}`,
      name: "新动作",
      kind: "shell",
      command: "echo hello",
      params: "",
      cwd: "~",
      env: "",
      keywords: "",
      pinned: false,
      visible: true,
    };
    actions.update((list) => [action, ...list]);
    selected.set(action.id);
    save();
    notice.set("已新建动作");
  };

  /** 删除当前动作；只剩一条时拒绝，避免表单失去可编辑对象。 */
  const removeAction = () => {
    if (actions().length <= 1) {
      notice.set("至少保留一个动作");
      return;
    }
    const rest = actions().filter((item) => item.id !== selected());
    actions.set(rest);
    selected.set(rest[0].id);
    save();
    notice.set("已删除动作");
  };

  return {
    actions,
    selected,
    query,
    current,
    select,
    patch,
    visibleActions,
    addAction,
    removeAction,
    save,
  };
}

/** 动作模型类型。 */
export type ActionsModel = ReturnType<typeof useActions>;
