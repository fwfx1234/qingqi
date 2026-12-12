// 连接列表的关注点：连接元数据、选中项、状态回写，以及新建连接弹层的表单。
//
// 这里不执行 SSH 命令——连接动作在 use-session 里；notice 由 model 注入，
// 因为“保存连接”的校验提示要与会话提示共用同一个状态栏位置。
import { signal } from "nsh";
import type { Signal } from "nsh";
import { DEFAULTS, EMPTY_FORM, type Connection, type ConnectionForm } from "./types";

/** 连接列表模型：在 `useSsh` 里调用一次。 */
export function useConnections(notice: Signal<string>) {
  const connections = signal<Connection[]>(DEFAULTS);
  const selectedId = signal("prod");
  const draft = signal(false);
  const form = signal<ConnectionForm>({ ...EMPTY_FORM });

  /** 当前选中的连接；列表被清空等边界情况下返回 undefined。 */
  const current = (): Connection | undefined => connections().find((item) => item.id === selectedId());

  /** 只回写选中连接，保持数组里其它连接的对象引用不变。 */
  const update = (id: string, patch: Partial<Connection>) => {
    connections.update((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const select = (id: string) => selectedId.set(id);
  const openDraft = () => draft.set(true);
  const closeDraft = () => draft.set(false);

  /** 表单字段逐个更新；每次生成新对象，避免原地修改 signal 里的旧值。 */
  const setForm = (patch: Partial<ConnectionForm>) => {
    form.update((value) => ({ ...value, ...patch }));
  };

  const addConnection = () => {
    const value = form();
    if (!value.host || !value.user) {
      notice.set("主机与用户名必填");
      return;
    }
    const id = `conn-${Date.now()}`;
    connections.update((list) => [
      ...list,
      {
        id,
        name: value.name || `${value.user}@${value.host}`,
        host: value.host,
        user: value.user,
        port: Number(value.port) || 22,
        auth: value.auth,
        keyPath: value.keyPath,
        state: "idle",
      },
    ]);
    selectedId.set(id);
    draft.set(false);
    notice.set("已保存连接");
  };

  return {
    connections,
    selectedId,
    draft,
    form,
    current,
    update,
    select,
    openDraft,
    closeDraft,
    setForm,
    addConnection,
  };
}

/** 连接列表模型类型。 */
export type ConnectionsModel = ReturnType<typeof useConnections>;
