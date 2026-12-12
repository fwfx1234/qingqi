// 远程管理模型门面：组合“连接列表”与“SSH 会话”两个关注点。
//
//   use-connections  连接元数据 / 选中项 / 新建连接弹层
//   use-session      终端输出 / 命令 / SFTP 文件 / 连接与断开
//
// connect 由 use-session 执行，但同时通过注入的 connections 模型回写连接状态
// （connecting → connected / failed），所以本文件只负责把两者接起来。
import { signal } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import { useConnections } from "./use-connections";
import { useSession } from "./use-session";

/** 远程管理模型：在 `SshConsole` 渲染期调用一次。 */
export function useSsh(ctx: PluginContext) {
  const qingqi = ctx.qingqi;
  // 提示文案跨“保存连接”和“连接 / 断开”两个子模型，放在门面里注入。
  const notice = signal("");
  const connections = useConnections(notice);
  const session = useSession(qingqi, notice, connections);

  return { notice, connections, session };
}

/** 模型类型：视图与各面板按需接收。 */
export type SshModel = ReturnType<typeof useSsh>;
