// 可复用的键值对表格：参数、请求头、环境变量三处共用同一套行结构与启用开关。
//
// 通过访问器读取数据（而不是接收数组快照），保证信号变化时 Each 能重新求值。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { KV } from "../types";

/** 键值对表格。 */
export function KeyValueTable(props: {
  /** 当前行集合；在 Each 里调用，保持响应式。 */
  items: () => KV[];
  /** 键 / 值输入框的宽度类，参数与请求头不同。 */
  keyClass?: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  addLabel: string;
  onToggle: (index: number) => void;
  onChange: (index: number, patch: Partial<KV>) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  return (
    <View>
      <Each of={props.items()} key={(item, index) => `${index}-${item.key}`}>
        {(item, index) => (
          <View class="flex-row items-center gap-3 py-1.5">
            <View
              class="h-4 w-4 items-center justify-center rounded border border-input"
              onPress={() => props.onToggle(index())}
            >
              <If when={item().enabled}>
                <Text class="text-[10px] text-primary">✓</Text>
              </If>
            </View>
            <Input
              value={item().key}
              onChange={({ value }) => props.onChange(index(), { key: value })}
              placeholder={props.keyPlaceholder}
              class={`${props.keyClass ?? "w-32"} rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground`}
            />
            <Input
              value={item().value}
              onChange={({ value }) => props.onChange(index(), { value })}
              placeholder={props.valuePlaceholder}
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
            />
            <TextButton label="移除" tone="muted" onPress={() => props.onRemove(index())} />
          </View>
        )}
      </Each>
      <TextButton label={props.addLabel} onPress={props.onAdd} />
    </View>
  );
}
