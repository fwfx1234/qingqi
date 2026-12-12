// 模板插件的列表形态：空态 + 可选行。
import { Scroll, Text, View } from "nsh";
import { EmptyView } from "../../ui/states";
import { Icon, type IconName } from "../../ui/Icon";
import type { TemplateModel } from "./use-template";

/** 模板列表。 */
export function TemplateListView(props: { model: TemplateModel }) {
  const model = props.model;
  return (
    <View class="flex-1 flex-col">
      <If when={model.items().length === 0}>
        <EmptyView title="没有匹配结果" hint="换一种输入再试" />
      </If>
      <Scroll class="flex-1 px-3 py-2">
        <Each of={model.items()} key={(item) => item.title + (item.description ?? "")}>
          {(item, index) => (
            <View
              class="h-[48px] flex-row items-center gap-3 rounded-(--radius-card) px-3"
              classList={{
                "bg-card": index() === model.selected(),
                "bg-transparent": index() !== model.selected(),
              }}
              onPress={() => {
                model.selected.set(index());
                void model.choose(item());
              }}
              onMouseEnter={() => model.selected.set(index())}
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
      <If when={Boolean(model.status())}>
        <Text class="border-t border-border px-4 py-1.5 text-[10.5px] text-primary">{model.status()}</Text>
      </If>
    </View>
  );
}
