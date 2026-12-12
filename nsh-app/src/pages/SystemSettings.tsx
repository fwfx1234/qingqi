// 系统设置：只负责侧栏、分类切换与状态栏的组合。
// 状态、权限检测与所有动作集中在 use-settings，分类元数据集中在 settings/sections。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { APP_VERSION } from "../core/version";
import { StatusBar } from "../ui/Controls";
import {
  DEFAULT_SETTINGS_CATEGORY,
  SETTINGS_SECTIONS,
  filterSettingsSections,
} from "./settings/sections";
import { useSettings } from "./settings/use-settings";

/**
 * 系统设置窗口。
 * 分类顺序与 `nav-*` testID 来自 `SETTINGS_SECTIONS`；这里不写任何业务逻辑。
 */
export function SystemSettings() {
  const model = useSettings(DEFAULT_SETTINGS_CATEGORY);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row bg-background">
        <View class="w-[22%] flex-col border-r border-border">
          <View class="px-3 py-3">
            <Input
              value={model.query()}
              onChange={({ value }) => model.query.set(value)}
              placeholder="搜索设置"
              class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1.5 text-[11px] text-foreground"
            />
          </View>
          <Scroll class="flex-1 px-2">
            <Each of={filterSettingsSections(model.query())} key={(section) => section.id}>
              {(section) => (
                <View
                  testID={`nav-${section().label}`}
                  class="mb-0.5 rounded-(--radius-control) px-3 py-2"
                  classList={{
                    "bg-accent": model.category() === section().label,
                    "bg-transparent": model.category() !== section().label,
                  }}
                  onPress={() => model.category.set(section().label)}
                >
                  <Text
                    class="text-[11px]"
                    classList={{
                      "font-semibold text-primary": model.category() === section().label,
                      "text-ink-2": model.category() !== section().label,
                    }}
                  >
                    {section().label}
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </View>

        <Scroll class="flex-1 px-6 py-4">
          <Each of={SETTINGS_SECTIONS} key={(section) => section.id}>
            {(section) => {
              const Section = section().Component;
              return (
                <If when={model.category() === section().label}>
                  <Section model={model} />
                </If>
              );
            }}
          </Each>
        </Scroll>
      </View>

      <StatusBar
        left={`配置已自动保存 · ${model.pluginList().length} 个插件 · ${model.enabledCount()} 启用`}
        center={<Text class="text-[11px] text-primary">{model.notice()}</Text>}
        right={`⌘F 搜索设置 · QingQi ${APP_VERSION}`}
      />
    </View>
  );
}
