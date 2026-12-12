// 右侧 SFTP 面板：远程路径、刷新、文件列表与空态；传输队列保持原有占位文案。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { EmptyState, TextButton } from "../../../src/ui/Controls";
import type { SshModel } from "../model";

/** SFTP 面板。 */
export function SftpPane(props: { model: SshModel }) {
  const session = props.model.session;

  return (
    <View class="w-[332px] flex-col border-l border-border">
      <View class="gap-2 border-b border-border px-3 py-2">
        <View class="flex-row items-center gap-2">
          <Text class="text-[11px] font-semibold text-foreground">SFTP</Text>
          <View class="flex-1" />
          <TextButton label="刷新" tone="muted" onPress={session.refreshFiles} />
        </View>
        <Input
          value={session.remotePath()}
          onChange={({ value }) => session.remotePath.set(value)}
          onSubmit={session.refreshFiles}
          class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
        />
      </View>
      <Scroll class="flex-1 px-2 py-2">
        <If when={session.files().length === 0}>
          <EmptyState symbol="▤" title="还没有文件列表" hint="连接后点刷新，或输入路径后回车" />
        </If>
        <Each of={session.files()} key={(file) => file.name}>
          {(file) => (
            <View class="flex-row items-center gap-2 border-b border-border py-1.5">
              <Text class="w-14 shrink-0 font-mono text-[10px] text-ink-3">{file().mode}</Text>
              <Text class="flex-1 text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
                {file().name}
              </Text>
              <Text class="font-mono text-[10px] text-ink-3">{file().size}</Text>
            </View>
          )}
        </Each>
      </Scroll>
      <View class="border-t border-border px-3 py-2">
        <Text class="text-[10.5px] text-ink-3">传输队列 0 · 上传 / 下载走同一引擎</Text>
      </View>
    </View>
  );
}
