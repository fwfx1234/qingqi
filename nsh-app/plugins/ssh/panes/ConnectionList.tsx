// 左栏连接列表：名称、用户@主机:端口与四态圆点；只读模型并转发选中事件。
import { Scroll, Text, View } from "nsh";
import type { SshModel } from "../model";

/** 连接列表面板。 */
export function ConnectionList(props: { model: SshModel }) {
  const connections = props.model.connections;

  return (
    <View class="w-[220px] flex-col border-r border-border">
      <Scroll class="flex-1 px-2 py-2">
        <Each of={connections.connections()} key={(item) => item.id}>
          {(item) => (
            <View
              class="mb-1 gap-1 rounded-(--radius-card) px-3 py-2"
              classList={{
                "bg-accent": connections.selectedId() === item().id,
                "bg-transparent": connections.selectedId() !== item().id,
              }}
              onPress={() => connections.select(item().id)}
            >
              <View class="flex-row items-center gap-2">
                <View
                  class="h-1.5 w-1.5 rounded-full"
                  classList={{
                    "bg-success": item().state === "connected",
                    "bg-warning": item().state === "connecting",
                    "bg-destructive": item().state === "failed",
                    "bg-ink-3/40": item().state === "idle",
                  }}
                />
                <Text class="flex-1 text-[12px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
                  {item().name}
                </Text>
              </View>
              <Text class="text-[10.5px] text-ink-3">
                {item().user}@{item().host}:{item().port}
              </Text>
            </View>
          )}
        </Each>
      </Scroll>
    </View>
  );
}
