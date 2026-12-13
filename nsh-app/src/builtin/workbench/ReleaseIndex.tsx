// Release 索引区：GitHub / Gitee 双渠道，填索引地址、逐个装官方插件。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { Segmented, TextButton } from "../../ui/Controls";
import type { WorkbenchModel } from "./model";

/** 插件索引（GitHub / Gitee 双渠道）：装好即进目录。 */
export function ReleaseIndex(props: { model: WorkbenchModel }) {
  const model = props.model;
  const gitee = () => model.indexChannel() === "gitee";
  return (
    <If when={model.showIndex()}>
      <View class="gap-1 border-b border-border px-5 py-2.5">
        <View class="flex-row items-center gap-2">
          <Text class="shrink-0 text-[11px] font-medium text-ink-2">下载渠道</Text>
          <Segmented
            value={model.indexChannel()}
            options={[
              { value: "github" as const, label: "GitHub", testID: "plugin-index-github" },
              { value: "gitee" as const, label: "Gitee", testID: "plugin-index-gitee" },
            ]}
            onChange={(value) => model.selectChannel(value)}
          />
          <Input
            testID="plugin-index-url"
            value={model.pluginIndexUrl()}
            onChange={({ value }) => model.changeIndexUrl(value)}
            placeholder={
              gitee()
                ? "Gitee Release API 或 plugins.json 附件地址"
                : "https://github.com/<owner>/<repo>/releases/latest/download/plugins.json"
            }
            class="h-7 w-[420px] rounded-(--radius-control) border border-input bg-card px-2 font-mono text-[10.5px] text-foreground"
          />
          <TextButton label="拉取" onPress={() => void model.loadIndex()} />
          <Text class="flex-1 text-[10px] text-ink-3">
            {model.indexLoading()
              ? "拉取中…"
              : model.indexNotice() || (gitee() ? "Gitee 默认从最新 Release 的附件里解析索引" : "填写 Release 索引地址后点「拉取」")}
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
