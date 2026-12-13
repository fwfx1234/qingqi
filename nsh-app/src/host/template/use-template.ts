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
  /**
   * 订阅启动器实时输入：由宿主层注入（内联画布 / 原生包容器），
   * SDK 侧的模板渲染器不直接依赖宿主 runtime。
   */
  subscribeInput?: (cb: (text: string) => void) => () => void;
}) {
  const items = signal<TemplateListItem[]>([]);
  const doc = signal("");
  const status = signal("");
  const selected = signal(0);

  effect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const enter = async (payload: string) => {
      const action: TemplateAction = { ...props.action, payload };
      try {
        const result = await props.handler.enter?.(action);
        if (!alive) return;
        if (typeof result === "string") doc.set(result);
        else if (Array.isArray(result)) {
          items.set(result);
          selected.set(0);
        }
      } catch (error) {
        if (alive) status.set(error instanceof Error ? error.message : String(error));
      }
    };

    // 内联形态：启动器顶栏每敲一个字都把最新正文交给模板插件。
    // 60ms 防抖：连续输入时只跑最后一次数据请求。
    const off = props.subscribeInput?.((text) => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void enter(text);
      }, 60);
    });
    void enter(props.input);
    return () => {
      alive = false;
      off?.();
      if (timer !== null) clearTimeout(timer);
    };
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
