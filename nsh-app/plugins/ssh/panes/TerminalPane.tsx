// 终端面板：会话标题与状态、深色输出区、清屏与命令输入行。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { SshModel } from "../model";

/** 终端面板。 */
export function TerminalPane(props: { model: SshModel }) {
  const { connections, session } = props.model;

  return (
    <View class="flex-1 flex-col">
      <View class="flex-row items-center gap-2 border-b border-border px-3 py-2">
        <Text class="text-[11px] font-semibold text-foreground">{connections.current()?.name ?? "未选择"}</Text>
        <Text class="text-[10.5px] text-ink-3">
          {connections.current()?.state === "connected" ? "已连接" : connections.current()?.error || "未连接"}
        </Text>
        <View class="flex-1" />
        <TextButton label="清屏" tone="muted" onPress={session.clear} />
      </View>
      <Scroll class="flex-1 bg-[#141413] px-4 py-3">
        <Each of={session.output()} key={(line) => line.slice(0, 32)}>
          {(line) => <Text class="font-mono text-[11.5px] leading-5 text-[#E6E1D8]">{line()}</Text>}
        </Each>
        <If when={session.output().length === 0}>
          <Text class="text-[11px] text-[#8E8A83]">选择左侧连接，点「连接」开始会话</Text>
        </If>
      </Scroll>
      <View class="flex-row items-center gap-2 border-t border-border px-3 py-2">
        <Text class="font-mono text-[11px] text-primary">$</Text>
        <Input
          value={session.command()}
          onChange={({ value }) => session.command.set(value)}
          onSubmit={session.send}
          placeholder="输入命令，回车执行"
          class="flex-1 border-0 bg-transparent font-mono text-[11.5px] text-foreground"
        />
        <TextButton label="执行" onPress={session.send} />
      </View>
    </View>
  );
}
