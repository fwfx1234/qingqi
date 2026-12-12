// 内联画布：启动器内嵌的插件渲染区（对齐 uTools 的 BrowserView）。
// 顶栏按设计稿 s04 `.lc-input`（52 高）：‹ 返回 · 插件名 · 「内联 · 展开画布」· 右侧「在独立窗口打开」+ esc。
// 下方是插件内容，不自绘窗口外壳。
import { Text, View } from "nsh";
import { Icon, type IconName } from "../ui/Icon";
import { definitionOf } from "../core/registry";
import { detachInline, closeInline } from "../core/runtime";
import type { InlineSession } from "../core/runtime";
import { InlinePluginView } from "./InlinePluginView";

export function InlineCanvas(props: { session: InlineSession }) {
  const def = definitionOf(props.session.pluginId);
  if (!def) return <View class="flex-1" />;
  return (
    <View class="flex-1 flex-col bg-background">
      <View class="h-[52px] shrink-0 flex-row items-center gap-3 border-b border-border/70 px-[22px]">
        <Text class="shrink-0 text-[15px] leading-[19px] text-ink-3" onPress={closeInline}>
          ‹
        </Text>
        <Icon name={(def.manifest.icon as IconName) ?? "launcher"} size={15} />
        <Text class="shrink-0 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
          {def.manifest.name}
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
      <View class="flex-1 flex-col overflow-hidden">
        <InlinePluginView session={props.session} />
      </View>
    </View>
  );
}
