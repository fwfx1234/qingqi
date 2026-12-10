// 模板插件渲染器：宿主按 none / list / doc 三种模式渲染，插件只给数据。
import { Scroll, Text, View, effect, signal } from "nsh";
import type { TemplateAction, TemplateHandler, TemplateListItem } from "../sdk/types";
import { EmptyView } from "../ui/States";
import { Icon, type IconName } from "../ui/Icon";

export function TemplateView(props: { handler: TemplateHandler; action: TemplateAction; input: string }) {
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

  if (props.handler.mode === "none") {
    return (
      <View class="flex-1 items-center justify-center gap-2">
        <Text class="text-[13px] text-foreground">已执行</Text>
        <Text class="text-[11px] text-ink-3">{status() || props.action.code}</Text>
      </View>
    );
  }

  if (props.handler.mode === "doc") {
    return (
      <Scroll class="flex-1 px-5 py-4">
        <Text class="text-[13px] leading-6 text-foreground">{doc() || "没有内容"}</Text>
      </Scroll>
    );
  }

  return (
    <View class="flex-1 flex-col">
      <If when={items().length === 0}>
        <EmptyView title="没有匹配结果" hint="换一种输入再试" />
      </If>
      <Scroll class="flex-1 px-3 py-2">
        <Each of={items()} key={(item) => item.title + (item.description ?? "")}>
          {(item, index) => (
            <View
              class="h-[48px] flex-row items-center gap-3 rounded-(--radius-card) px-3"
              classList={{ "bg-card": index() === selected(), "bg-transparent": index() !== selected() }}
              onPress={() => {
                selected.set(index());
                void choose(item());
              }}
              onMouseEnter={() => selected.set(index())}
            >
              <Icon name={(item().icon as IconName) ?? "zap"} size={14} />
              <View class="flex-1 gap-0.5">
                <Text class="text-[12.5px] font-medium text-foreground" style={{ numberOfLines: 1 }}>
                  {item().title}
                </Text>
                <If when={item().description}>
                  <Text class="text-[10.5px] text-ink-3" style={{ numberOfLines: 1 }}>
                    {item().description ?? ""}
                  </Text>
                </If>
              </View>
            </View>
          )}
        </Each>
      </Scroll>
      <If when={Boolean(status())}>
        <Text class="border-t border-border px-4 py-1.5 text-[10.5px] text-primary">{status()}</Text>
      </If>
    </View>
  );
}
