// 远程引擎：SSH 交互会话与一次性命令执行。
// 进程由 nsh 的 spawn / run 承载，输出通过事件总线广播给插件终端视图。
import { spawn, run as runCommand } from "process";
import type { RemoteSession } from "../../sdk/types";
import { emit } from "./events";

const sessions = new Map<string, RemoteSession>();
const shells = new Map<string, ReturnType<typeof spawn>>();

function shellArgs(opts: { host: string; user: string; port?: number; keyPath?: string }): string[] {
  const args = ["-tt", "-o", "StrictHostKeyChecking=accept-new", "-p", String(opts.port ?? 22)];
  if (opts.keyPath) args.push("-i", opts.keyPath);
  args.push(`${opts.user}@${opts.host}`);
  return args;
}

export const remoteEngine = {
  async connect(opts: {
    id?: string;
    host: string;
    user: string;
    port?: number;
    keyPath?: string;
  }): Promise<RemoteSession> {
    const id = opts.id ?? `${opts.user}@${opts.host}:${opts.port ?? 22}`;
    const existing = sessions.get(id);
    if (existing && existing.status === "connected") return { ...existing };
    const session: RemoteSession = {
      id,
      host: opts.host,
      user: opts.user,
      port: opts.port ?? 22,
      status: "connecting",
    };
    sessions.set(id, session);
    try {
      const child = spawn("ssh", shellArgs(opts), { stdin: "pipe" });
      shells.set(id, child);
      // 输出只广播给订阅者，不再留一份无限增长的进程内缓冲。
      child.on("stdout", (text) => {
        emit({ type: "terminal.output", sessionId: id, payload: { text } });
      });
      child.on("stderr", (text) => {
        emit({ type: "terminal.output", sessionId: id, payload: { text } });
      });
      child.on("exit", (result) => {
        session.status = result.code === 0 ? "closed" : "failed";
        if (result.code !== 0) session.error = `ssh exited with ${result.code ?? result.signal}`;
        emit({ type: "terminal.exit", sessionId: id, payload: result });
      });
      session.status = "connected";
      emit({ type: "terminal.ready", sessionId: id, payload: { id } });
    } catch (error) {
      session.status = "failed";
      session.error = error instanceof Error ? error.message : String(error);
      emit({ type: "terminal.error", sessionId: id, payload: { message: session.error } });
    }
    return { ...session };
  },

  async write(sessionId: string, data: string): Promise<void> {
    const child = shells.get(sessionId);
    if (!child) throw new Error("session not connected");
    child.write(data);
  },

  async exec(sessionId: string, command: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
    const session = sessions.get(sessionId);
    if (!session) throw new Error("session not connected");
    const args = ["-o", "BatchMode=yes", "-p", String(session.port)];
    args.push(`${session.user}@${session.host}`, command);
    const output = await runCommand("ssh", args, { timeoutMs: 30_000 });
    return { code: output.code ?? null, stdout: output.stdout, stderr: output.stderr };
  },

  async disconnect(sessionId: string): Promise<void> {
    shells.get(sessionId)?.kill();
    shells.delete(sessionId);
    const session = sessions.get(sessionId);
    if (session) session.status = "closed";
  },

  list(): RemoteSession[] {
    return [...sessions.values()].map((s) => ({ ...s }));
  },
};
