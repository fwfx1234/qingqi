// API 调试器模型：把三个关注点组合起来，并向视图暴露稳定的门面。
//
//   use-workspace     集合 / 当前接口 / 环境变量 / 持久化
//   use-sender        发送请求 / 响应 / 超时 / 格式化
//   use-curl-import   cURL 解析与导入
//
// 视图只依赖本文件的 `ApiModel`，不直接碰 Storage / fetch / Rust 引擎。
import { signal } from "nsh";
import type { PluginContext } from "../../src/sdk/types";
import type { Request } from "./types";
import { useCurlImport } from "./use-curl-import";
import { useSender } from "./use-sender";
import { useWorkspace } from "./use-workspace";

/** API 调试器模型：在 `ApiDebugger` 渲染期调用一次。 */
export function useApiDebugger(ctx: PluginContext) {
  const qingqi = ctx.qingqi;
  const notice = signal("");
  const tab = signal("params");

  const workspace = useWorkspace(notice);
  const sender = useSender(notice, workspace);

  /** 切换接口时清掉上一个接口的响应与提示，避免张冠李戴。 */
  const resetForSelection = () => {
    tab.set("params");
    sender.clear();
  };

  const select = (request: Request) => {
    workspace.selectById(request.id);
    resetForSelection();
    notice.set("");
  };

  const addRequest = () => {
    resetForSelection();
    workspace.addRequest();
  };

  const removeRequest = () => {
    workspace.removeRequest();
    tab.set("params");
    sender.clear();
  };

  const curl = useCurlImport(qingqi, notice, workspace, resetForSelection);

  return {
    notice,
    tab,
    workspace,
    sender,
    curl,
    select,
    addRequest,
    removeRequest,
  };
}

/** 模型类型：视图与各面板按需接收。 */
export type ApiModel = ReturnType<typeof useApiDebugger>;
