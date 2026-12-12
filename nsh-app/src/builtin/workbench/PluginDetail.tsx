// 原生插件信息、测试运行与卸载。
import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { isPluginEnabled } from "../../core/prefs";
import { TextButton, Toggle } from "../../ui/Controls";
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

            <View class="flex-row items-center gap-3">
              <Text class="text-[11px] text-ink-2">启用状态</Text>
              <Toggle
                checked={isPluginEnabled(row().id)}
                label={`启用 ${row().name}`}
                onChange={(next) => model.setEnabled(row(), next)}
              />
              <Text class="text-[10.5px] text-ink-3">{isPluginEnabled(row().id) ? "已启用" : "已停用"}</Text>
            </View>

            <View class="flex-row gap-2">
              <Button class="rounded-(--radius-control) bg-primary px-3 py-1.5" onPress={model.test}>
                <Text class="text-[11.5px] text-primary-foreground">测试运行</Text>
              </Button>
              <If when={row().source === "已安装"}>
                <TextButton label="卸载" tone="danger" onPress={() => model.confirmUnload.set(true)} />
              </If>
            </View>

          </>
        )}
      </If>
      <If when={!model.selected()}>
        <Text class="text-[12px] text-ink-3">从左侧选一个插件</Text>
      </If>

    </View>
  );
}
