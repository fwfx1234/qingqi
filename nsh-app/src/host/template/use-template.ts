// 模板插件的数据状态：进入时拉取列表 / 文档，选择时回调 handler。
//
// 只处理数据与错误文案，三种展示形态在 TemplateListView 与 TemplateView 里。
import { effect, signal } from "nsh";
import type { TemplateAction, TemplateHandler, TemplateListItem } from "../../sdk/types";

/** 模板视图模型。 */
export function useTemplate(props: {
  handler: TemplateHandler;
  action: TemplateAction;
  input: string;
}) {
  const items = signal<TemplateListItem[]>([]);
  const doc = signal("");
  const status = signal("");
  const selected = signal(0);

  effect(() => {
    const action: TemplateAction = { ...props.action, payload: props.input };
    void (async () => {
      try {
        const result = await props.handler.enter?.(action);
        if (typeof result === "string") doc.set(result);
        else if (Array.isArray(result)) {
          items.set(result);
          selected.set(0);
        }
      } catch (error) {
        status.set(error instanceof Error ? error.message : String(error));
      }
    })();
  });

  const choose = async (item: TemplateListItem) => {
    try {
      await props.handler.select?.({ ...props.action, payload: props.input }, item);
      status.set(`已处理：${item.title}`);
    } catch (error) {
      status.set(error instanceof Error ? error.message : String(error));
    }
  };

  return { items, doc, status, selected, choose };
}

/** 模板视图模型类型。 */
export type TemplateModel = ReturnType<typeof useTemplate>;
