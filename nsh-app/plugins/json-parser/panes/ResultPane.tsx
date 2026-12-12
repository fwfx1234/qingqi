// 右栏：JSONPath 结果、命中数、错误态与常用路径。
import { Text, View } from "nsh";
import { JsonCode, Pill, SecLabel } from "../../../src/ui/kit";
import { MOD } from "../format";
import type { JsonModel } from "../use-json";

/** 结果面板。 */
export function ResultPane(props: { model: JsonModel }) {
  const model = props.model;
  return (
    <View class="flex-1 min-w-0 flex-col px-4 py-3">
      <View class="flex-row items-center gap-2">
        <SecLabel text="JSONPath 结果" />
        <View class="flex-1" />
        <If when={model.result() && !model.error()}>
          <Pill
            tone="acc"
            mono
            text={`${model.query() || "$"} · 命中 ${model.result()?.matches ?? 0} 项`}
          />
        </If>
      </View>

      <If when={model.error()}>
        <View class="mt-2 rounded-[6px] border border-destructive/[0.28] border-l-2 border-l-destructive bg-destructive/[0.08] px-3 py-2.5">
          <Text class="text-[13px] leading-[19px] font-semibold text-foreground">
            {model.error()?.phase === "query" ? "查询失败" : "JSON 无效"}
          </Text>
          <Text class="mt-1 text-[12px] leading-[17px] text-ink-2">{model.error()?.message ?? ""}</Text>
          <Text class="mt-1 text-[11px] leading-[16px] text-ink-3">
            {`第 ${model.error()?.line ?? 0} 行 · 第 ${model.error()?.column ?? 0} 列`}
          </Text>
        </View>
      </If>

      <If when={!model.error()}>
        <View class="mt-2 flex-1 min-h-0">
          <If when={model.result() && model.result()!.output.length > 0}>
            <JsonCode text={model.result()!.output} gutter class="flex-1" />
          </If>
          <If when={!model.result() || model.result()!.output.length === 0}>
            <View class="flex-1 items-center justify-center gap-1">
              <Text class="text-[13px] leading-[19px] font-semibold text-foreground">结果会显示在这里</Text>
              <Text class="text-[11px] leading-[16px] text-ink-2">
                粘贴 JSON 后点「查询」，或用上方按钮格式化 / 压缩 / 校验
              </Text>
            </View>
          </If>
        </View>
      </If>

      <If when={model.paths().length > 0}>
        <View class="mt-3 shrink-0 flex-col gap-1.5">
          <SecLabel text="常用路径" />
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={model.paths()} key={(path) => path}>
              {(path) => (
                <Pill
                  mono
                  text={path()}
                  tone={model.query() === path() ? "acc" : "default"}
                  onPress={() => {
                    model.query.set(path());
                    model.run("query");
                  }}
                />
              )}
            </Each>
          </View>
        </View>
      </If>

      <Text class="mt-3 shrink-0 text-[11px] leading-[16px] text-ink-3">
        {`${MOD}↵ 运行查询 · 结果自动复制`}
      </Text>
    </View>
  );
}
