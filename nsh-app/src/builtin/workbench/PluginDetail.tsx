// 右侧详情（58%）：插件信息、测试/打包/卸载、粘贴 plugin.json 安装、最近扫描结果与错误。
import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { TextButton } from "../../ui/Controls";
import type { WorkbenchModel } from "./model";

/** 插件详情与操作区。 */
export function PluginDetail(props: { model: WorkbenchModel }) {
  const model = props.model;
  return (
    <View class="flex-1 flex-col gap-3 px-5 py-4">
      <If when={model.selected()}>
        {(row) => (
          <>
            <View class="gap-1">
              <Text class="text-[15px] font-semibold text-foreground">{row().name}</Text>
              <Text class="text-[11px] text-ink-3">{row().def.manifest.description}</Text>
              <Text class="mt-1 font-mono text-[10.5px] text-ink-3">{row().id}</Text>
            </View>

            <View class="flex-row gap-2">
              <Button class="rounded-(--radius-control) bg-primary px-3 py-1.5" onPress={model.test}>
                <Text class="text-[11.5px] text-primary-foreground">测试运行</Text>
              </Button>
              <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void model.pack()}>
                <Text class="text-[11.5px] text-foreground">打包为 JSON</Text>
              </Button>
              <If when={row().source === "运行期" || row().source === "已安装"}>
                <TextButton label="卸载" tone="danger" onPress={() => model.confirmUnload.set(true)} />
              </If>
            </View>

            <View class="gap-1.5">
              <Text class="text-[11px] font-medium text-ink-2">安装插件包（粘贴 plugin.json 内容）</Text>
              <Input
                testID="plugin-package-input"
                value={model.packageText()}
                onChange={({ value }) => model.packageText.set(value)}
                placeholder='{"id":"com.example.foo", "manifest":{...}, "template":{"open":{"mode":"doc","enter":{"op":"template","value":"{{payload}}"}}}}'
                multiline
                class="h-24 w-full rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[10.5px] text-foreground"
              />
              <View>
                <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void model.install()}>
                  <Text class="text-[11.5px] text-foreground">安装并重扫</Text>
                </Button>
              </View>
            </View>
          </>
        )}
      </If>
      <If when={!model.selected()}>
        <Text class="text-[12px] text-ink-3">从左侧选一个插件</Text>
      </If>

      {/* 最近一次加载结果 */}
      <If when={model.results().length > 0}>
        <View class="gap-1 rounded-(--radius-card) border border-border bg-card p-3">
          <Text class="text-[11px] font-medium text-ink-2">最近扫描结果</Text>
          <Each of={model.results()} key={(r) => r.id}>
            {(r) => (
              <Text class="text-[10.5px]" classList={{ "text-primary": r().ok, "text-destructive": !r().ok }}>
                {r().ok ? "✓" : "✗"} {r().id} — {r().message}
              </Text>
            )}
          </Each>
        </View>
      </If>
      <If when={model.loadErrors().length > 0}>
        <View class="gap-1 rounded-(--radius-card) border border-destructive p-3">
          <Each of={model.loadErrors()} key={(e) => e}>
            {(e) => <Text class="text-[10.5px] text-destructive">{e()}</Text>}
          </Each>
        </View>
      </If>
    </View>
  );
}
