// 启动器：输入 → 匹配 → 内联 / 开窗，一套键盘模型贯穿（设计稿 03 / 04 / 19）。
//
// 状态机在 ./launcher/model，视图按顶栏 / 结果列表 / 错误条 / 底栏分开；
// 这里只负责组合与「内联画布 / 列表」二选一。
import { Text, View } from "nsh";
import { inlineSession } from "../core/runtime";
import { executionFailure } from "../core/failures";
import { InlineCanvas } from "./InlineCanvas";
import { SearchBar } from "./launcher/SearchBar";
import { ResultList } from "./launcher/ResultList";
import { ExecutionErrorBar } from "./launcher/ExecutionErrorBar";
import { LauncherFooter } from "./launcher/LauncherFooter";
import { useLauncher } from "./launcher/model";

export function Launcher() {
  const model = useLauncher();

  return (
    <View class="flex-1 flex-col bg-transparent">
      {/* 顶栏只有一条：内联时在同一输入框两侧补上插件身份，输入框本身不重挂载。 */}
      <SearchBar model={model} />

      <If when={Boolean(model.notice())}>
        <View class="border-b border-border px-5 py-1.5">
          <Text class="text-[11px] text-destructive">{model.notice()}</Text>
        </View>
      </If>

      <If when={Boolean(inlineSession())}>
        <InlineCanvas session={inlineSession() ?? { pluginId: "", featureId: "", input: "" }} />
      </If>

      <If when={!inlineSession()}>
        <ResultList model={model} />
        <If when={Boolean(executionFailure())}>
          <ExecutionErrorBar model={model} />
        </If>
        <LauncherFooter />
      </If>
    </View>
  );
}
