// 新建连接弹层（设计稿 21）：名称 / 用户名 / 主机 / 端口 / 认证方式。
// 只负责表单展示与转发；校验、保存与连接动作都在模型里。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { Segmented, TextButton } from "../../../src/ui/Controls";
import type { SshModel } from "../model";

/** 新建连接弹层。 */
export function NewConnectionDialog(props: { model: SshModel }) {
  const { connections, session } = props.model;

  return (
    <If when={connections.draft()}>
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
      >
        <View class="w-[460px] gap-3 rounded-(--radius-panel) border border-border bg-card p-5 shadow-2xl">
          <Text class="text-[14px] font-semibold text-foreground">新建连接</Text>
          <Text class="text-[11px] text-ink-3">认证方式默认密钥；密码只用于本次会话，不落盘。</Text>
          <View class="flex-row gap-3">
            <Input
              value={connections.form().name}
              onChange={({ value }) => connections.setForm({ name: value })}
              placeholder="名称（可选）"
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
            />
            <Input
              value={connections.form().user}
              onChange={({ value }) => connections.setForm({ user: value })}
              placeholder="用户名"
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
            />
          </View>
          <View class="flex-row gap-3">
            <Input
              value={connections.form().host}
              onChange={({ value }) => connections.setForm({ host: value })}
              placeholder="主机"
              class="flex-[2] rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
            />
            <Input
              value={connections.form().port}
              onChange={({ value }) => connections.setForm({ port: value })}
              placeholder="端口"
              class="w-20 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
            />
          </View>
          <Segmented
            value={connections.form().auth}
            options={[
              { value: "key", label: "密钥" },
              { value: "password", label: "密码" },
            ]}
            onChange={(value) => connections.setForm({ auth: value })}
          />
          <If when={connections.form().auth === "key"}>
            <Input
              value={connections.form().keyPath}
              onChange={({ value }) => connections.setForm({ keyPath: value })}
              placeholder="私钥路径"
              class="w-full rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[11px] text-foreground"
            />
          </If>
          <View class="flex-row items-center justify-end gap-3 pt-1">
            <TextButton label="取消" tone="muted" onPress={connections.closeDraft} />
            <TextButton label="测试连接" tone="muted" onPress={session.connect} />
            <TextButton label="保存并连接" onPress={connections.addConnection} />
          </View>
        </View>
      </View>
    </If>
  );
}
