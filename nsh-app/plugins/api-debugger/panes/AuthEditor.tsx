// 鉴权编辑器：无 / Bearer / Basic 三种模式，字段随模式切换。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { Request } from "../types";
import type { WorkspaceModel } from "../use-workspace";

const MODES: { value: Request["authMode"]; label: string }[] = [
  { value: "none", label: "无" },
  { value: "bearer", label: "Bearer" },
  { value: "basic", label: "Basic" },
];

/** 鉴权编辑器。 */
export function AuthEditor(props: { workspace: WorkspaceModel }) {
  const workspace = props.workspace;
  const current = () => workspace.current();
  return (
    <View class="gap-2 py-1">
      <View class="flex-row items-center gap-3">
        <Text class="w-14 text-[11px] text-ink-3">方式</Text>
        <Each of={MODES} key={(mode) => mode.value}>
          {(mode) => (
            <Text
              class="text-[11px]"
              classList={{
                "font-semibold text-primary": current().authMode === mode().value,
                "text-ink-2": current().authMode !== mode().value,
              }}
              onPress={() => workspace.update({ authMode: mode().value })}
            >
              {mode().label}
            </Text>
          )}
        </Each>
      </View>

      <If when={current().authMode === "bearer"}>
        <View class="flex-row items-center gap-3">
          <Text class="w-14 text-[11px] text-ink-3">Token</Text>
          <Input
            value={current().token}
            onChange={({ value }) => workspace.update({ token: value })}
            placeholder="{{token}}"
            class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
          />
        </View>
      </If>

      <If when={current().authMode === "basic"}>
        <View class="flex-row items-center gap-3">
          <Text class="w-14 text-[11px] text-ink-3">用户名</Text>
          <Input
            value={current().username}
            onChange={({ value }) => workspace.update({ username: value })}
            class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
          />
          <Text class="text-[11px] text-ink-3">密码</Text>
          <Input
            value={current().password}
            onChange={({ value }) => workspace.update({ password: value })}
            masked
            class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
          />
        </View>
      </If>
    </View>
  );
}
