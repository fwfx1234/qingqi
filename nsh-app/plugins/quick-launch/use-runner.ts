// 运行模型：真实子进程、流式输出、退出结果与运行历史。
//
// 依赖动作模型拿「当前动作」，但不修改动作表；历史单独持久化，
// 这样编辑/删除动作不会连带改写已经发生的运行记录。
import { effect, signal } from "nsh";
import type { Signal } from "nsh";
import type { Qingqi, SpawnHandle } from "../../src/sdk/types";
import { HISTORY_KEY, HISTORY_LIMIT, type RunRecord } from "./types";
import type { ActionsModel } from "./use-actions";

/** 运行模型：在 `useQuickLaunch` 里调用一次。 */
export function useRunner(qingqi: Qingqi | undefined, actions: ActionsModel, notice: Signal<string>) {
  const history = signal<RunRecord[]>([]);
  const stdout = signal("");
  const stderr = signal("");
  const running = signal(false);
  const exitCode = signal<number | null>(null);
  const duration = signal(0);
  let child: SpawnHandle | null = null;
  let startedAt = 0;
  let loaded = false;

  const saveHistory = () => void qingqi?.store.set(HISTORY_KEY, history());

  // 历史与动作表分开恢复：即使动作表被重置，旧运行记录仍可回看。
  effect(() => {
    if (!qingqi || loaded) return;
    loaded = true;
    void qingqi.store.get<RunRecord[]>(HISTORY_KEY).then((saved) => {
      if (Array.isArray(saved)) history.set(saved);
    });
  });

  /** 当前动作的运行记录，最近一条在前。 */
  const runs = () => history().filter((record) => record.actionId === actions.current()?.id);
  const lastRun = (): RunRecord | undefined => runs()[0];

  const stop = () => {
    child?.kill();
    child = null;
    running.set(false);
    notice.set("已停止运行");
  };

  /** 执行当前动作：URL 交给宿主打开，其余在 Rust 侧起 /bin/sh 并流式回传。 */
  const execute = async () => {
    const action = actions.current();
    if (!qingqi || !action) return;
    if (running()) stop();
    stdout.set("");
    stderr.set("");
    exitCode.set(null);
    duration.set(0);

    if (action.kind === "url") {
      const target = action.command.trim();
      if (!target) {
        notice.set("请填写要打开的 URL");
        return;
      }
      try {
        await qingqi.app.openExternal(target);
        notice.set(`已打开 ${target}`);
      } catch (error) {
        notice.set(`打开失败：${String((error as { message?: string })?.message ?? error)}`);
      }
      return;
    }

    const line = [action.command, action.params].filter(Boolean).join(" ");
    const command = action.env.trim() ? `${action.env.trim()} ${line}` : line;
    running.set(true);
    startedAt = Date.now();
    notice.set("运行中…");
    stdout.set(`$ ${command}\n`);

    let buffer = "";
    let errors = "";
    // `~` 只有 shell 认识；这里先展开成绝对路径再交给宿主进程。
    const home = (await qingqi.app.paths()).home;
    const cwd = action.cwd.trim() ? action.cwd.trim().replace(/^~/, home) : undefined;
    try {
      child = qingqi.proc.spawn("/bin/sh", ["-lc", command], {
        cwd,
        stdin: "null",
      });
    } catch (error) {
      running.set(false);
      notice.set(`无法启动：${String((error as { message?: string })?.message ?? error)}`);
      return;
    }

    child.on("stdout", (chunk: string) => {
      buffer = (buffer + chunk).slice(-200_000);
      stdout.set(`$ ${command}\n${buffer}`);
    });
    child.on("stderr", (chunk: string) => {
      errors = (errors + chunk).slice(-200_000);
      stderr.set(errors);
    });
    child.on("exit", (result: { code?: number | null; signal?: string | null }) => {
      const spent = Date.now() - startedAt;
      duration.set(spent);
      exitCode.set(result.code ?? null);
      running.set(false);
      child = null;
      const record: RunRecord = {
        id: `${Date.now()}`,
        actionId: action.id,
        actionName: action.name,
        at: Date.now(),
        duration: spent,
        code: result.code ?? null,
      };
      history.set([record, ...history()].slice(0, HISTORY_LIMIT * 4));
      saveHistory();
      notice.set(`已运行 ${action.name}（exit ${result.code ?? "signal"}）`);
    });
  };

  /** 只清当前动作的历史，其他动作的记录保留。 */
  const clearHistory = () => {
    history.set(history().filter((record) => record.actionId !== actions.current().id));
    saveHistory();
    notice.set("已清空当前动作的历史");
  };

  const copyOutput = async () => {
    if (!qingqi) return;
    await qingqi.clipboard.writeText(stdout() + (stderr() ? `\n[stderr]\n${stderr()}` : ""));
    notice.set("已复制输出");
  };

  return {
    history,
    stdout,
    stderr,
    running,
    exitCode,
    duration,
    runs,
    lastRun,
    execute,
    stop,
    clearHistory,
    copyOutput,
  };
}

/** 运行模型类型。 */
export type RunnerModel = ReturnType<typeof useRunner>;
