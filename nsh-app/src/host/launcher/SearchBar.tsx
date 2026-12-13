// 启动器顶栏：搜索态是「放大镜 + 输入框 + 类型 + 命中数」，
// 内联态整条切到「返回 · 插件身份 · 同一个输入框 · 独立窗口 / esc」。
//
// 关键：输入框本身**不随形态切换重挂载**。声明了 `inline.launcherInput` 的插件
// 进入后仍用这条输入框打字并实时转发（`setInlineInput`）；其它插件则把焦点让给
// 画布，避免顶栏的输入法浮层压住插件自己的输入框 / 按钮。
import { Text, View, effect } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";
import { Icon, type IconName } from "../../ui/Icon";
import { executionFailure } from "../../core/failures";
import { definitionOf } from "../../core/registry";
import { closeInline, detachInline, inlineSession, setInlineInput } from "../../core/runtime";
import { IDLE_HINT, type LauncherModel } from "./model";

/** 顶栏（68 高，整条可拖动窗口）。 */
export function SearchBar(props: { model: LauncherModel }) {
  const model = props.model;
  const inline = () => inlineSession();
  const plugin = () => (inline() ? definitionOf(inline()!.pluginId) : undefined);
  const name = () => plugin()?.manifest.name ?? inline()?.pluginId ?? "";
  const liveInput = () => plugin()?.manifest.inline?.launcherInput === true;
  let inputRef: InputRef | null = null;
  /** 上次处理过焦点的内联插件：只在进入 / 切换插件时动焦点，不跟着每次输入重聚焦。 */
  let focusedPlugin = "";

  // 焦点跟着形态走：只有声明 `inline.launcherInput` 的插件才继续占用顶栏输入框；
  // 其它插件把焦点放给画布，否则 macOS 的 field editor 会盖住插件自己的控件。
  // 退出内联时回到搜索框，恢复「打开启动器即可打字」。
  effect(() => {
    const session = inlineSession();
    if (!session) {
      if (focusedPlugin) {
        focusedPlugin = "";
        inputRef?.focus();
      }
      return;
    }
    if (session.pluginId === focusedPlugin) return;
    focusedPlugin = session.pluginId;
    if (liveInput()) inputRef?.focus();
    else inputRef?.blur();
  });

  return (
    <View class="h-[68px] shrink-0 flex-row items-center gap-3 border-b border-border px-5" desktop={{ windowDrag: true }}>
      <If when={Boolean(inline())}>
        <View testID="inline-header" class="shrink-0 flex-row items-center gap-2.5">
          <Text
            testID="inline-back"
            class="px-1 text-[15px] leading-[19px] text-ink-3"
            onPress={closeInline}
          >
            ‹
          </Text>
          <Icon name={(plugin()?.manifest.icon as IconName) ?? "launcher"} size={16} />
          <Text class="shrink-0 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
            {name()}
          </Text>
          <View class="shrink-0 rounded-[4px] bg-muted px-1.5 py-0.5">
            <Text class="text-[10px] leading-[15px] text-ink-3">内联</Text>
          </View>
        </View>
      </If>
      <If when={!inline()}>
        <Icon name="launcher" size={18} />
      </If>

      <Input
        testID="launcher-input"
        ref={(ref) => {
          inputRef = ref;
          model.attachInput(ref);
        }}
        value={inline()?.input ?? model.query()}
        onChange={({ value }) => (inline() ? setInlineInput(value) : model.setQuery(value))}
        onKeyDown={model.onKey}
        placeholder={inline() ? `输入内容，实时同步到「${name()}」` : model.commandPalette() ? "全部命令" : "输入命令或搜索"}
        autoFocus
        class="flex-1 border-0 bg-transparent text-[19px] font-semibold text-foreground"
      />

      <If when={Boolean(inline())}>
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
      </If>

      <If when={!inline()}>
        <If when={Boolean(model.query())}>
          <View class="rounded-(--radius-control) bg-accent px-2 py-0.5">
            <Text class="text-[10.5px] text-accent-foreground">{model.kindLabel()}</Text>
          </View>
        </If>
        <Text
          class="text-[11px]"
          classList={{ "text-destructive": Boolean(executionFailure()), "text-ink-3": !executionFailure() }}
        >
          {executionFailure()
            ? "执行失败"
            : model.query().trim()
              ? `共 ${model.resultCount()} 项`
              : IDLE_HINT}
        </Text>
        <View class="rounded-(--radius-control) bg-muted px-2 py-1">
          <Text class="text-[11px] text-ink-3">esc</Text>
        </View>
      </If>
    </View>
  );
}
