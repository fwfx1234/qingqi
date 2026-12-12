// 启动器顶栏：放大镜 + 输入框 + 输入类型徽章 + 右侧状态（执行失败 / 内联 / 命中数）。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { Icon } from "../../ui/Icon";
import { inlineSession } from "../../core/runtime";
import { executionFailure } from "../../core/failures";
import { IDLE_HINT, type LauncherModel } from "./model";

/** 顶栏（68 高，整条可拖动窗口）。 */
export function SearchBar(props: { model: LauncherModel }) {
  const model = props.model;
  return (
    <View class="h-[68px] shrink-0 flex-row items-center gap-3 border-b border-border px-5" desktop={{ windowDrag: true }}>
      <Icon name="launcher" size={18} />
      <Input
        testID="launcher-input"
        ref={(ref) => model.attachInput(ref)}
        value={model.query()}
        onChange={({ value }) => model.setQuery(value)}
        onKeyDown={model.onKey}
        placeholder={model.commandPalette() ? "全部命令" : "输入命令或搜索"}
        autoFocus
        class="flex-1 border-0 bg-transparent text-[19px] font-semibold text-foreground"
      />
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
          : inlineSession()
            ? "内联"
            : model.query().trim()
              ? `共 ${model.resultCount()} 项`
              : IDLE_HINT}
      </Text>
      <View class="rounded-(--radius-control) bg-muted px-2 py-1">
        <Text class="text-[11px] text-ink-3">esc</Text>
      </View>
    </View>
  );
}
