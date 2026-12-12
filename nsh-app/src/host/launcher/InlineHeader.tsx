// 内联插件顶栏：由启动器承担，不再在画布内重复画一层。
//
// 进入内联后启动器顶栏整条切换成插件身份（返回 · 图标 + 名称 · 展开提示 · 独立窗口 · esc），
// 搜索输入随结果列表一起让位给插件内容；退出内联时再切回 SearchBar。
// 度量沿用原画布顶栏（52 高），拖动行为与启动器顶栏一致。
import { Text, View } from "nsh";
import { Icon, type IconName } from "../../ui/Icon";
import { definitionOf } from "../../core/registry";
import { closeInline, detachInline } from "../../core/runtime";
import type { InlineSession } from "../../core/runtime/state";

/** 内联顶栏：启动器在 `inlineSession()` 存在时用它替代搜索栏。 */
export function InlineHeader(props: { session: InlineSession }) {
  const def = definitionOf(props.session.pluginId);
  return (
    <View
      testID="inline-header"
      class="h-[52px] shrink-0 flex-row items-center gap-3 border-b border-border/70 px-[22px]"
      desktop={{ windowDrag: true }}
    >
      <Text
        testID="inline-back"
        class="shrink-0 text-[15px] leading-[19px] text-ink-3"
        onPress={closeInline}
      >
        ‹
      </Text>
      <Icon name={(def?.manifest.icon as IconName) ?? "launcher"} size={15} />
      <Text class="shrink-0 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
        {def?.manifest.name ?? props.session.pluginId}
      </Text>
      <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">内联 · 展开画布</Text>
      <View class="flex-1" />
      <Text
        class="shrink-0 text-[11px] leading-[16px] text-primary"
        style={{ numberOfLines: 1 }}
        onPress={detachInline}
      >
        在独立窗口打开
      </Text>
      <View class="shrink-0 rounded-[5px] border border-input bg-card px-1.5 py-[2px]">
        <Text class="text-[11px] leading-[16px] text-ink-3">esc</Text>
      </View>
    </View>
  );
}
