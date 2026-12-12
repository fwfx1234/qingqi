// SSH 会话的关注点：终端输出 / 命令、SFTP 文件列表与远程路径，以及连接、发送、断开。
//
// 连接列表的元数据通过 use-connections 的模型读取并回写状态；本文件不复制连接数组，
// 只保留“终端与文件”这类会话内状态，避免两处各自维护一份连接状态。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { Qingqi } from "../../src/sdk/types";
import type { Connection, RemoteFile } from "./types";
import type { ConnectionsModel } from "./use-connections";

/** 会话模型：在 `useSsh` 里调用一次。 */
export function useSession(qingqi: Qingqi, notice: Signal<string>, connections: ConnectionsModel) {
  const output = signal<string[]>([]);
  const command = signal("");
  const remotePath = signal("/var/www");
  const files = signal<RemoteFile[]>([]);
  /** 已订阅终端输出的会话 id；重复连接同一会话时不再叠加监听。 */
  const subscribed = new Set<string>();

  /**
   * 订阅某个会话的终端输出。
   *
   * 引擎在 `connect` 时只会复用同一 id 的会话，重复 connect 不会产生新进程；
   * 若每次都再挂一个 onEvent，同一行输出就会被追加多次。按会话 id 记忆一次即可，
   * 断开后重连仍是同一 id，旧监听继续按 sessionId 过滤，输出语义不变。
   */
  const subscribeOutput = (sessionId: string) => {
    if (subscribed.has(sessionId)) return;
    subscribed.add(sessionId);
    qingqi.engines.remote.onEvent((event) => {
      if (event.sessionId !== sessionId) return;
      if (event.type === "terminal.output") {
        const payload = event.payload as { text?: string };
        const text = payload.text;
        if (text) output.update((lines) => [...lines, ...text.split("\n").filter(Boolean)]);
      }
    });
  };

  /** 把 `ls -la` 的文本行解析成 SFTP 列表；失败时保留空列表而不是抛错。 */
  const refreshFiles = async () => {
    const target = connections.current();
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
    const target = connections.current();
    if (!target) return;
    connections.update(target.id, { state: "connecting", error: undefined });
    output.set([`$ ssh ${target.user}@${target.host} -p ${target.port}`]);
    try {
      const session = await qingqi.engines.remote.connect({
        id: target.id,
        host: target.host,
        user: target.user,
        port: target.port,
        keyPath: target.auth === "key" ? target.keyPath : undefined,
      });
      connections.update(target.id, { state: session.status === "connected" ? "connected" : "failed", error: session.error });
      if (session.status === "connected") {
        notice.set("已建立连接");
        subscribeOutput(target.id);
        void refreshFiles();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      connections.update(target.id, { state: "failed", error: message });
      output.update((lines) => [...lines, `连接失败：${message}`]);
    }
  };

  /** 输入命令：已连接走交互 shell，未连接则用一次性 exec 兼容演示环境。 */
  const send = async () => {
    const target = connections.current();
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

  /** 断开会话并把连接状态收回 idle；先尽力杀进程，再更新界面，避免残留连接。 */
  const disconnect = async () => {
    const target = connections.current();
    if (!target) return;
    await qingqi.engines.remote.disconnect(target.id).catch(() => undefined);
    connections.update(target.id, { state: "idle", error: undefined });
    notice.set("已断开连接");
  };

  const clear = () => output.set([]);

  return {
    output,
    command,
    remotePath,
    files,
    notice,
    subscribeOutput,
    refreshFiles,
    connect,
    send,
    disconnect,
    clear,
  };
}

/** 会话模型类型。 */
export type SessionModel = ReturnType<typeof useSession>;
