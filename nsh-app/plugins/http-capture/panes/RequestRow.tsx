// 一条请求行：树状与列表共用，`showHost` 决定是否显示域名列。
import { Text, View } from "nsh";
import type { CaptureEntry } from "../../../src/sdk/types";
import { formatBytes } from "../../../src/ui/format";

/** 请求行。 */
export function RequestRow(props: {
  entry: CaptureEntry;
  showHost: boolean;
  active: boolean;
  onSelect: () => void;
}) {
  const entry = () => props.entry;
  return (
    <View
      testID={`capture-${props.entry.id}`}
      class="flex-row items-center border-b border-border px-3 py-1.5"
      classList={{ "bg-[#FBEAE8]": props.active, "bg-transparent": !props.active }}
      onPress={props.onSelect}
    >
      <Text
        class="w-14 text-[10px] font-semibold"
        classList={{
          "text-primary": entry().method === "GET",
          "text-success": entry().method === "POST",
          "text-destructive": entry().method === "DELETE",
          "text-warning":
            entry().method !== "GET" && entry().method !== "POST" && entry().method !== "DELETE",
        }}
      >
        {entry().method}
      </Text>
      <If when={props.showHost}>
        <Text class="w-36 text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
          {entry().host}
        </Text>
      </If>
      <Text class="flex-1 font-mono text-[11px] text-ink-2" style={{ numberOfLines: 1 }}>
        {entry().path}
      </Text>
      <Text
        class="w-12 text-right text-[11px]"
        classList={{
          "text-destructive": entry().status >= 400 || entry().status === 0,
          "text-success": entry().status < 400 && entry().status > 0,
          "text-ink-3": entry().status === 0,
        }}
      >
        {entry().status || "ERR"}
      </Text>
      <Text class="w-16 text-right text-[10px] text-ink-3">{formatBytes(entry().size)}</Text>
      <Text class="w-14 text-right text-[10px] text-ink-3">{entry().timeMs}ms</Text>
    </View>
  );
}
