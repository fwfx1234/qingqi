// 远程管理：连接列表 / 终端 / SFTP 三栏，新建连接走弹层表单（设计稿 07 / 21）。
// 引擎来自 qingqi.engines.remote（当前为进程内实现，接口与 helper 一致）。
import { Scroll, Text, View, signal } from "nsh";
import { Input } from "nsh/base";
import type { PluginContext, Qingqi } from "../../src/sdk/types";
import { EmptyState, Segmented, StatusBar, TextButton } from "../../src/ui/Controls";

interface Connection {
  id: string;
  name: string;
  host: string;
  user: string;
  port: number;
  auth: "key" | "password";
  keyPath: string;
  state: "idle" | "connecting" | "connected" | "failed";
  error?: string;
}

const DEFAULTS: Connection[] = [
  { id: "prod", name: "生产环境", host: "prod.shop.com", user: "deploy", port: 22, auth: "key", keyPath: "~/.ssh/id_ed25519", state: "idle" },
  { id: "staging", name: "预发布", host: "staging.shop.com", user: "deploy", port: 22, auth: "key", keyPath: "~/.ssh/id_ed25519", state: "idle" },
  { id: "db", name: "跳板机", host: "10.0.8.12", user: "ops", port: 2222, auth: "password", keyPath: "", state: "idle" },
];

export function SshConsole(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;
  const connections = signal<Connection[]>(DEFAULTS);
  const selectedId = signal("prod");
  const output = signal<string[]>([]);
  const command = signal("");
  const draft = signal(false);
  const form = signal({ name: "", host: "", port: "22", user: "", auth: "key" as "key" | "password", keyPath: "~/.ssh/id_ed25519" });
  const remotePath = signal("/var/www");
  const files = signal<{ name: string; size: string; mode: string }[]>([]);
  const notice = signal("");
  const current = (): Connection | undefined => connections().find((item) => item.id === selectedId());

  const update = (id: string, patch: Partial<Connection>) => {
    connections.update((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const refreshFiles = async () => {
    const target = current();
    if (!target) return;
    const result = await qingqi.engines.remote.exec(target.id, `ls -la ${remotePath()}`).catch(() => ({ stdout: "", stderr: "" }));
    const parsed = result.stdout
      .split("\n")
      .filter((line) => line && !line.startsWith("total"))
      .map((line) => {
        const parts = line.split(/\s+/);
        return { mode: parts[0] ?? "", size: parts[4] ?? "", name: parts.slice(8).join(" ") || parts[parts.length - 1] };
      })
      .filter((entry) => entry.name && entry.name !== "." && entry.name !== "..");
    files.set(parsed);
  };

  const connect = async () => {
    const target = current();
    if (!target) return;
    update(target.id, { state: "connecting", error: undefined });
    output.set([`$ ssh ${target.user}@${target.host} -p ${target.port}`]);
    try {
      const session = await qingqi.engines.remote.connect({
        id: target.id,
        host: target.host,
        user: target.user,
        port: target.port,
        keyPath: target.auth === "key" ? target.keyPath : undefined,
      });
      update(target.id, { state: session.status === "connected" ? "connected" : "failed", error: session.error });
      if (session.status === "connected") {
        notice.set("已建立连接");
        qingqi.engines.remote.onEvent((event) => {
          if (event.sessionId !== target.id) return;
          if (event.type === "terminal.output") {
            const payload = event.payload as { text?: string };
            if (payload.text) output.update((lines) => [...lines, ...payload.text!.split("\n").filter(Boolean)]);
          }
        });
        void refreshFiles();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      update(target.id, { state: "failed", error: message });
      output.update((lines) => [...lines, `连接失败：${message}`]);
    }
  };

  const send = async () => {
    const target = current();
    if (!target || !command().trim()) return;
    const line = command();
    command.set("");
    output.update((lines) => [...lines, `$ ${line}`]);
    if (target.state === "connected") {
      await qingqi.engines.remote.write(target.id, `${line}\n`).catch((error) => {
        output.update((lines) => [...lines, `写入失败：${String(error)}`]);
      });
    } else {
      const result = await qingqi.engines.remote
        .exec(target.id, line)
        .catch((error) => ({ stdout: "", stderr: String(error) }));
      output.update((lines) => [...lines, ...(result.stdout + result.stderr).split("\n").filter(Boolean)]);
    }
  };

  const addConnection = () => {
    const value = form();
    if (!value.host || !value.user) {
      notice.set("主机与用户名必填");
      return;
    }
    const id = `conn-${Date.now()}`;
    connections.update((list) => [
      ...list,
      {
        id,
        name: value.name || `${value.user}@${value.host}`,
        host: value.host,
        user: value.user,
        port: Number(value.port) || 22,
        auth: value.auth,
        keyPath: value.keyPath,
        state: "idle",
      },
    ]);
    selectedId.set(id);
    draft.set(false);
    notice.set("已保存连接");
  };

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-row items-center gap-3 border-b border-border px-4 py-2">
        <Text class="text-[11px] text-ink-2">连接</Text>
        <View class="flex-1" />
        <TextButton label="＋ 新建连接" onPress={() => draft.set(true)} />
        <TextButton label={current()?.state === "connected" ? "断开" : "连接"} tone="muted" onPress={connect} />
      </View>

      <View class="flex-1 flex-row overflow-hidden">
        <View class="w-[220px] flex-col border-r border-border">
          <Scroll class="flex-1 px-2 py-2">
            <Each of={connections()} key={(item) => item.id}>
              {(item) => (
                <View
                  class="mb-1 gap-1 rounded-(--radius-card) px-3 py-2"
                  classList={{ "bg-accent": selectedId() === item().id, "bg-transparent": selectedId() !== item().id }}
                  onPress={() => selectedId.set(item().id)}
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

        <View class="flex-1 flex-col">
          <View class="flex-row items-center gap-2 border-b border-border px-3 py-2">
            <Text class="text-[11px] font-semibold text-foreground">{current()?.name ?? "未选择"}</Text>
            <Text class="text-[10.5px] text-ink-3">
              {current()?.state === "connected" ? "已连接" : current()?.error || "未连接"}
            </Text>
            <View class="flex-1" />
            <TextButton label="清屏" tone="muted" onPress={() => output.set([])} />
          </View>
          <Scroll class="flex-1 bg-[#141413] px-4 py-3">
            <Each of={output()} key={(line) => line.slice(0, 32)}>
              {(line) => <Text class="font-mono text-[11.5px] leading-5 text-[#E6E1D8]">{line()}</Text>}
            </Each>
            <If when={output().length === 0}>
              <Text class="text-[11px] text-[#8E8A83]">选择左侧连接，点「连接」开始会话</Text>
            </If>
          </Scroll>
          <View class="flex-row items-center gap-2 border-t border-border px-3 py-2">
            <Text class="font-mono text-[11px] text-primary">$</Text>
            <Input
              value={command()}
              onChange={({ value }) => command.set(value)}
              onSubmit={send}
              placeholder="输入命令，回车执行"
              class="flex-1 border-0 bg-transparent font-mono text-[11.5px] text-foreground"
            />
            <TextButton label="执行" onPress={send} />
          </View>
        </View>

        <View class="w-[332px] flex-col border-l border-border">
          <View class="gap-2 border-b border-border px-3 py-2">
            <View class="flex-row items-center gap-2">
              <Text class="text-[11px] font-semibold text-foreground">SFTP</Text>
              <View class="flex-1" />
              <TextButton label="刷新" tone="muted" onPress={refreshFiles} />
            </View>
            <Input
              value={remotePath()}
              onChange={({ value }) => remotePath.set(value)}
              onSubmit={refreshFiles}
              class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
            />
          </View>
          <Scroll class="flex-1 px-2 py-2">
            <If when={files().length === 0}>
              <EmptyState symbol="▤" title="还没有文件列表" hint="连接后点刷新，或输入路径后回车" />
            </If>
            <Each of={files()} key={(file) => file.name}>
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
      </View>

      <If when={draft()}>
        <View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
        >
          <View class="w-[460px] gap-3 rounded-(--radius-panel) border border-border bg-card p-5 shadow-2xl">
            <Text class="text-[14px] font-semibold text-foreground">新建连接</Text>
            <Text class="text-[11px] text-ink-3">认证方式默认密钥；密码只用于本次会话，不落盘。</Text>
            <View class="flex-row gap-3">
              <Input
                value={form().name}
                onChange={({ value }) => form.set({ ...form(), name: value })}
                placeholder="名称（可选）"
                class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
              />
              <Input
                value={form().user}
                onChange={({ value }) => form.set({ ...form(), user: value })}
                placeholder="用户名"
                class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
              />
            </View>
            <View class="flex-row gap-3">
              <Input
                value={form().host}
                onChange={({ value }) => form.set({ ...form(), host: value })}
                placeholder="主机"
                class="flex-[2] rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
              />
              <Input
                value={form().port}
                onChange={({ value }) => form.set({ ...form(), port: value })}
                placeholder="端口"
                class="w-20 rounded-(--radius-control) border border-input bg-card px-3 py-2 text-[12px] text-foreground"
              />
            </View>
            <Segmented
              value={form().auth}
              options={[
                { value: "key", label: "密钥" },
                { value: "password", label: "密码" },
              ]}
              onChange={(value) => form.set({ ...form(), auth: value })}
            />
            <If when={form().auth === "key"}>
              <Input
                value={form().keyPath}
                onChange={({ value }) => form.set({ ...form(), keyPath: value })}
                placeholder="私钥路径"
                class="w-full rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[11px] text-foreground"
              />
            </If>
            <View class="flex-row items-center justify-end gap-3 pt-1">
              <TextButton label="取消" tone="muted" onPress={() => draft.set(false)} />
              <TextButton label="测试连接" tone="muted" onPress={connect} />
              <TextButton label="保存并连接" onPress={addConnection} />
            </View>
          </View>
        </View>
      </If>

      <StatusBar
        left={`${connections().length} 个连接 · ${connections().filter((item) => item.state === "connected").length} 个已连接`}
        right={<Text class="text-[10px] text-primary">{notice() || "密钥认证优先，密码不落盘"}</Text>}
      />
    </View>
  );
}
