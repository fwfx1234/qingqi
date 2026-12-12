// 远程管理：连接列表 / 终端 / SFTP 三栏，新建连接走弹层表单（设计稿 07 / 21）。
// 引擎来自 qingqi.engines.remote；状态在 ./model（连接列表 + 会话两个子模型），
// 视图按面板拆开，本文件只负责组合。
import { Text, View } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { StatusBar, TextButton } from "../../src/ui/Controls";
import { ConnectionList } from "./panes/ConnectionList";
import { NewConnectionDialog } from "./panes/NewConnectionDialog";
import { SftpPane } from "./panes/SftpPane";
import { TerminalPane } from "./panes/TerminalPane";
import { useSsh } from "./model";

export function SshConsole(props: { ctx: PluginContext }) {
  const model = useSsh(props.ctx);
  const { connections, session } = model;

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-row items-center gap-3 border-b border-border px-4 py-2">
        <Text class="text-[11px] text-ink-2">连接</Text>
        <View class="flex-1" />
        <TextButton label="＋ 新建连接" onPress={connections.openDraft} />
        <TextButton
          label={connections.current()?.state === "connected" ? "断开" : "连接"}
          tone="muted"
          onPress={() =>
            connections.current()?.state === "connected" ? session.disconnect() : session.connect()
          }
        />
      </View>

      <View class="flex-1 flex-row overflow-hidden">
        <ConnectionList model={model} />
        <TerminalPane model={model} />
        <SftpPane model={model} />
      </View>

      <NewConnectionDialog model={model} />

      <StatusBar
        left={`${connections.connections().length} 个连接 · ${
          connections.connections().filter((item) => item.state === "connected").length
        } 个已连接`}
        right={<Text class="text-[10px] text-primary">{session.notice() || "密钥认证优先，密码不落盘"}</Text>}
      />
    </View>
  );
}
