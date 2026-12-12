// 请求编辑器：页签导航 + 参数 / 请求头 / 请求体 / 鉴权 / 变量五个面板。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { Signal } from "nsh";
import { buildUrl } from "../types";
import type { ApiModel } from "../model";
import { AuthEditor } from "./AuthEditor";
import { KeyValueTable } from "./KeyValueTable";

/** 页签定义：id 用于状态，label 用于展示。 */
const TABS = [
  { id: "params", label: "参数" },
  { id: "headers", label: "请求头" },
  { id: "body", label: "请求体" },
  { id: "auth", label: "鉴权" },
  { id: "vars", label: "变量" },
];

/** 请求编辑器。 */
export function RequestTabs(props: { model: ApiModel }) {
  const { workspace, tab } = props.model;
  const current = () => workspace.current();

  return (
    <View class="flex-1 flex-col overflow-hidden">
      <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
        <Each of={TABS} key={(item) => item.id}>
          {(item) => (
            <Text
              class="text-[11px]"
              classList={{
                "font-semibold text-primary": tab() === item().id,
                "text-ink-2": tab() !== item().id,
              }}
              onPress={() => tab.set(item().id)}
            >
              {item().label}
            </Text>
          )}
        </Each>
        <View class="flex-1" />
        <Text class="text-[10px] text-ink-3">实际 URL：{buildUrl(current(), workspace.vars())}</Text>
      </View>

      <Scroll class="h-60 border-b border-border px-4 py-2">
        <If when={tab() === "params"}>
          <KeyValueTable
            items={() => current().params}
            keyPlaceholder="参数名"
            addLabel="＋ 添加参数"
            onToggle={(index) => workspace.updateParam(index, { enabled: !current().params[index].enabled })}
            onChange={workspace.updateParam}
            onRemove={workspace.removeParam}
            onAdd={workspace.addParam}
          />
        </If>

        <If when={tab() === "headers"}>
          <KeyValueTable
            items={() => current().headers}
            keyClass="w-40"
            keyPlaceholder="Header"
            addLabel="＋ 添加请求头"
            onToggle={(index) => workspace.updateHeader(index, { enabled: !current().headers[index].enabled })}
            onChange={workspace.updateHeader}
            onRemove={workspace.removeHeader}
            onAdd={workspace.addHeader}
          />
        </If>

        <If when={tab() === "body"}>
          <Input
            value={current().body}
            onChange={({ value }) => workspace.update({ body: value })}
            placeholder='{ "key": "value" }'
            multiline
            class="h-48 w-full rounded-(--radius-card) border border-input bg-card p-3 font-mono text-[11px] text-foreground"
          />
          <Text class="mt-1 text-[10px] text-ink-3">GET / HEAD 不发送请求体；其它方法原样发送。</Text>
        </If>

        <If when={tab() === "auth"}>
          <AuthEditor workspace={workspace} />
        </If>

        <If when={tab() === "vars"}>
          <Text class="text-[10.5px] text-ink-3">
            发送前会把 URL、请求头、请求体里的 {"{{变量}}"} 替换为下面的值。
          </Text>
          <KeyValueTable
            items={() => workspace.vars()}
            keyClass="w-32"
            keyPlaceholder="变量名"
            addLabel="＋ 添加变量"
            onToggle={(index) => workspace.setVar(index, { enabled: !workspace.vars()[index].enabled })}
            onChange={workspace.setVar}
            onRemove={workspace.removeVar}
            onAdd={workspace.addVar}
          />
        </If>
      </Scroll>
    </View>
  );
}

/** 页签类型：供视图层标注。 */
export type RequestTab = Signal<string>;
