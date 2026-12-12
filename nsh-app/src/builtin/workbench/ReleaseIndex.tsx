// Release 索引区：填索引地址、逐个装官方插件。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../ui/Controls";
import type { WorkbenchModel } from "./model";

/** GitHub 插件索引（装好即进目录）。 */
export function ReleaseIndex(props: { model: WorkbenchModel }) {
  const model = props.model;
  return (
    <If when={model.showIndex()}>
      <View class="gap-1 border-b border-border px-5 py-2.5">
        <View class="flex-row items-center gap-2">
          <Text class="text-[11px] font-medium text-ink-2">GitHub 插件</Text>
          <Input
            testID="plugin-index-url"
            value={model.pluginIndexUrl()}
            onChange={({ value }) => model.pluginIndexUrl.set(value)}
            placeholder="https://github.com/<owner>/<repo>/releases/latest/download/plugins.json"
            class="h-7 w-[420px] rounded-(--radius-control) border border-input bg-card px-2 font-mono text-[10.5px] text-foreground"
          />
          <Text class="flex-1 text-[10px] text-ink-3">
            {model.indexLoading() ? "拉取中…" : model.indexNotice() || "填写自己的 Release 索引后点「浏览 Release」"}
          </Text>
        </View>
        <Each of={model.pluginIndex()} key={(entry) => entry.id}>
          {(entry) => (
            <View class="flex-row items-center gap-2 py-1">
              <Text class="w-40 shrink-0 text-[11.5px] text-foreground">{entry().name}</Text>
              <Text class="w-14 shrink-0 font-mono text-[10px] text-ink-3">{entry().version}</Text>
              <Text class="flex-1 text-[10.5px] text-ink-3" style={{ numberOfLines: 1 }}>
                {entry().description}
              </Text>
              <If when={model.installedIds().has(entry().id)}>
                <Text class="text-[10px] text-primary">已安装</Text>
              </If>
              <If when={!model.installedIds().has(entry().id)}>
                <TextButton label="安装" onPress={() => model.installIndexed(entry())} />
              </If>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}
