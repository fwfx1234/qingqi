// 快速启动（设计稿 s10）：240 宽动作栏 + 动作表单（两列）+ 运行历史 + 深色输出区。
//
// 进程由宿主 `proc.spawn` 执行（Rust 侧拉起 /bin/sh 并流式回传），
// TSX 只负责表单、历史表格与输出滚动；退出码与耗时都来自真实进程。
import { Clipboard, Scroll, Text, View, effect, signal } from "nsh";
import type { KeyEvent } from "nsh";
import { Input } from "nsh/base";
import { Btn, BtnText, FormRow, MiniHead, Pill, SecLabel, StatusBar, Switch } from "../../src/ui/Kit";
import { chordOf, hintOf } from "../../src/ui/keys";
import { applyExtra, applyNote } from "../../src/ui/title";
import type { PluginContext, SpawnHandle } from "../../src/sdk";

type Kind = "shell" | "python" | "node" | "url";

interface Action {
  /** 动作 id。 */
  id: string;
  name: string;
  kind: Kind;
  /** 命令本身；`url` 类型下是要打开的地址。 */
  command: string;
  params: string;
  cwd: string;
  /** `KEY=value` 形式的环境变量，空格分隔。 */
  env: string;
  /** 启动器搜索关键词。 */
  keywords: string;
  pinned: boolean;
  /** 是否参与启动器搜索。 */
  visible: boolean;
}

interface RunRecord {
  id: string;
  actionId: string;
  actionName: string;
  at: number;
  /** 耗时（毫秒）。 */
  duration: number;
  code: number | null;
}

const ACTIONS_KEY = "quick.actions";
const HISTORY_KEY = "quick.history";
/** 历史保留条数（设计稿「最近 8 条」）。 */
const HISTORY_LIMIT = 8;

const DEFAULT_ACTIONS: Action[] = [
  {
    id: "a1",
    name: "启动开发环境",
    kind: "shell",
    command: "./dev-up.sh",
    params: "--env staging --watch",
    cwd: "~/develop/qingqi",
    env: "RUST_LOG=debug",
    keywords: "dev 启动 up",
    pinned: true,
    visible: true,
  },
  {
    id: "a2",
    name: "重跑迁移脚本",
    kind: "python",
    command: "python3 migrate.py",
    params: "--verbose",
    cwd: "~/develop/qingqi",
    env: "",
    keywords: "migrate db",
    pinned: false,
    visible: true,
  },
  {
    id: "a3",
    name: "打包并发布",
    kind: "node",
    command: "node release.js",
    params: "--tag latest",
    cwd: "~/develop/qingqi",
    env: "",
    keywords: "release 打包",
    pinned: false,
    visible: true,
  },
  {
    id: "a4",
    name: "打开预发后台",
    kind: "url",
    command: "https://staging.admin.shop.com",
    params: "",
    cwd: "",
    env: "",
    keywords: "staging admin",
    pinned: false,
    visible: true,
  },
];

/** 类型标牌：shell 用青瓷实底，python 用警示色，其余青瓷字。 */
function KindPill(props: { kind: Kind }) {
  const solid = props.kind === "shell" ? "bg-accent" : "bg-secondary";
  const ink = props.kind === "python" ? "text-warning" : "text-primary";
  return (
    <View class={"shrink-0 rounded-[4px] px-1.5 py-[2px] " + solid}>
      <Text class={"text-[11px] leading-[16px] font-semibold " + ink}>{props.kind.toUpperCase()}</Text>
    </View>
  );
}

/** 时间戳 → `11-04 10:41`。 */
function stampOf(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function QuickLaunch(props: { ctx?: PluginContext }) {
  const qingqi = props.ctx?.qingqi;
  const actions = signal<Action[]>(DEFAULT_ACTIONS);
  const history = signal<RunRecord[]>([]);
  const selected = signal("a1");
  const query = signal("");
  const stdout = signal("");
  const stderr = signal("");
  const running = signal(false);
  const exitCode = signal<number | null>(null);
  const duration = signal(0);
  const notice = signal("");
  const loaded = signal(false);
  const collapsed = signal(false);
  let child: SpawnHandle | null = null;
  let startedAt = 0;

  // 持久化：动作表与历史各一份，走宿主 store（按插件隔离）。
  effect(() => {
    if (!qingqi || loaded()) return;
    loaded.set(true);
    void qingqi.store.get<Action[]>(ACTIONS_KEY).then((saved) => {
      if (Array.isArray(saved) && saved.length) {
        actions.set(saved);
        selected.set(saved[0].id);
      }
    });
    void qingqi.store.get<RunRecord[]>(HISTORY_KEY).then((saved) => {
      if (Array.isArray(saved)) history.set(saved);
    });
  });

  const saveActions = () => void qingqi?.store.set(ACTIONS_KEY, actions());
  const saveHistory = () => void qingqi?.store.set(HISTORY_KEY, history());

  const current = (): Action => actions().find((item) => item.id === selected()) ?? actions()[0];
  const patch = (next: Partial<Action>) => {
    const id = selected();
    actions.update((list) => list.map((item) => (item.id === id ? { ...item, ...next } : item)));
    saveActions();
  };

  const visibleActions = () => {
    const needle = query().trim().toLowerCase();
    if (!needle) return actions();
    return actions().filter((item) =>
      [item.name, item.keywords, item.command, item.kind].some((field) => field.toLowerCase().includes(needle))
    );
  };

  const runs = () => history().filter((record) => record.actionId === current()?.id);
  const lastRun = (): RunRecord | undefined => runs()[0];

  const stop = () => {
    child?.kill();
    child = null;
    running.set(false);
    notice.set("已停止运行");
  };

  /** 执行当前动作：URL 交给宿主打开，其余在 Rust 侧起 /bin/sh 并流式回传。 */
  const execute = async () => {
    const action = current();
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

  const addAction = () => {
    const action: Action = {
      id: `a${Date.now()}`,
      name: "新动作",
      kind: "shell",
      command: "echo hello",
      params: "",
      cwd: "~",
      env: "",
      keywords: "",
      pinned: false,
      visible: true,
    };
    actions.update((list) => [action, ...list]);
    selected.set(action.id);
    saveActions();
    notice.set("已新建动作");
  };

  const removeAction = () => {
    if (actions().length <= 1) {
      notice.set("至少保留一个动作");
      return;
    }
    const rest = actions().filter((item) => item.id !== selected());
    actions.set(rest);
    selected.set(rest[0].id);
    saveActions();
    notice.set("已删除动作");
  };

  const copyOutput = async () => {
    if (!qingqi) return;
    await qingqi.clipboard.writeText(stdout() + (stderr() ? `\n[stderr]\n${stderr()}` : ""));
    notice.set("已复制输出");
  };

  // 标题栏：新建 / 删除（设计稿把窗口级动作放在标题栏右侧）。
  applyExtra(
    props.ctx,
    `actions-${actions().length}`,
    <View class="flex-row items-center gap-2">
      <BtnText label="＋ 新建动作" onPress={addAction} testID="quick-add" />
      <BtnText label="删除" tone="danger" onPress={removeAction} testID="quick-remove" />
    </View>
  );

  // 标题栏摘要：当前动作最近一次运行的结果。
  const run = lastRun();
  applyNote(
    props.ctx,
    running() ? "运行中" : run ? `最近 exit ${run.code ?? "signal"} · ${(run.duration / 1000).toFixed(1)}s` : ""
  );

  const onKey = (event: KeyEvent) => {
    if (chordOf(event) === "mod+shift+r") void execute();
  };

  const lineCount = (text: string) => (text ? text.split("\n").length : 0);

  return (
    <View class="flex-1 flex-row bg-background" onKeyDown={onKey}>
      {/* 动作栏 */}
      <View class="w-[240px] shrink-0 flex-col border-r border-border px-2 pt-2.5">
        <Input
          value={query()}
          onChange={(e: { value: string }) => query.set(e.value)}
          placeholder="⌕ 搜索动作"
          class="h-[30px] w-full shrink-0 rounded-[6px] border border-input bg-card px-2 text-[11px] text-foreground"
          testID="quick-search"
        />
        <View class="mx-1.5 mb-1.5 mt-2 flex-row items-center">
          <SecLabel text="动作" />
          <View class="flex-1" />
          <Text class="text-[11px] leading-[16px] text-ink-3">{String(actions().length)}</Text>
        </View>
        <Scroll class="flex-1">
          <Each of={visibleActions()} key={(item) => item.id}>
            {(item) => (
              <View
                class="mb-[2px] rounded-[6px] px-2.5 py-2"
                classList={{ "bg-accent": selected() === item().id }}
                onPress={() => selected.set(item().id)}
                testID={`quick-action-${item().id}`}
              >
                <View class="flex-row items-center gap-1.5">
                  <KindPill kind={item().kind} />
                  <Text class="flex-1 text-[12px] leading-[17px] text-foreground" style={{ numberOfLines: 1 }}>
                    {item().name}
                  </Text>
                  <If when={selected() === item().id}>
                    <Text class="text-[11px] leading-[16px] text-primary">⌃</Text>
                  </If>
                </View>
                <Text class="mt-1 font-mono text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
                  {`${item().kind} · ${item().command}`}
                </Text>
              </View>
            )}
          </Each>
        </Scroll>
        <View class="mt-2.5 border-t border-border px-1.5 pb-2 pt-2">
          <Text class="text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {lastRun()
              ? `最近 exit ${lastRun()?.code ?? "signal"} · ${((lastRun()?.duration ?? 0) / 1000).toFixed(1)} s`
              : "还没有运行记录"}
          </Text>
        </View>
      </View>

      <View class="flex-1 flex-col">
        {/* 动作抬头：类型 + 名称 + 置顶 + 运行 / 停止 */}
        <View class="shrink-0 flex-row items-center gap-2 border-b border-border px-3.5 py-2">
          <KindPill kind={current().kind} />
          <Input
            value={current().name}
            onChange={(e: { value: string }) => patch({ name: e.value })}
            class="min-w-32 text-[15px] leading-[22px] text-foreground"
            testID="quick-name"
          />
          <BtnText
            label={current().pinned ? "取消置顶" : "置顶"}
            tone="muted"
            onPress={() => patch({ pinned: !current().pinned })}
          />
          <View class="flex-1" />
          <View class="flex-row items-center gap-2">
            <Btn
              label={running() ? "运行中…" : "运行"}
              glyph="▶"
              tone="primary"
              compact
              disabled={running()}
              onPress={() => void execute()}
              testID="quick-run"
            />
            <Btn label="停止" glyph="■" compact disabled={!running()} onPress={stop} testID="quick-stop" />
          </View>
        </View>

        {/* 动作表单：两列 */}
        <View class="shrink-0 border-b border-border px-3.5 py-2.5">
          <View class="flex-row items-center gap-2">
            <SecLabel text="动作表单" />
            <BtnText
              label={collapsed() ? "⌄ 展开" : "⌃ 折叠"}
              tone="muted"
              onPress={() => collapsed.set(!collapsed())}
              testID="quick-fold"
            />
          </View>
          <If when={!collapsed()}>
            <View class="mt-1.5 flex-row gap-3">
              <View class="flex-1 gap-1.5">
                <FormRow label="类型" w={64}>
                  <View class="flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px]">
                    <Each of={["shell", "python", "node", "url"] as Kind[]} key={(kind) => kind}>
                      {(kind) => (
                        <View
                          class="shrink-0 rounded-[4px] px-2 py-[2px]"
                          classList={{ "bg-card shadow-sm": current().kind === kind() }}
                          onPress={() => patch({ kind: kind() })}
                          testID={`quick-kind-${kind()}`}
                        >
                          <Text
                            class="text-[11px] leading-[16px]"
                            classList={{
                              "text-foreground": current().kind === kind(),
                              "text-ink-2": current().kind !== kind(),
                            }}
                          >
                            {kind()}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </FormRow>
                <FormRow label="命令 / URL" w={64}>
                  <Input
                    value={current().command}
                    onChange={(e: { value: string }) => patch({ command: e.value })}
                    class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                    testID="quick-command"
                  />
                </FormRow>
                <FormRow label="参数" w={64}>
                  <Input
                    value={current().params}
                    onChange={(e: { value: string }) => patch({ params: e.value })}
                    class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                    testID="quick-params"
                  />
                </FormRow>
              </View>
              <View class="flex-1 gap-1.5">
                <FormRow label="工作目录" w={64}>
                  <Input
                    value={current().cwd}
                    onChange={(e: { value: string }) => patch({ cwd: e.value })}
                    class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                    testID="quick-cwd"
                  />
                </FormRow>
                <FormRow label="环境变量" w={64}>
                  <Input
                    value={current().env}
                    onChange={(e: { value: string }) => patch({ env: e.value })}
                    placeholder="KEY=value KEY2=value2"
                    class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                    testID="quick-env"
                  />
                </FormRow>
                <FormRow label="关键词" w={64}>
                  <Input
                    value={current().keywords}
                    onChange={(e: { value: string }) => patch({ keywords: e.value })}
                    class="h-7 flex-1 rounded-[6px] border border-input bg-card px-2 font-mono text-[11px] text-foreground"
                    testID="quick-keywords"
                  />
                </FormRow>
              </View>
            </View>
            <View class="mt-1.5 flex-row items-center gap-3">
              <FormRow label="启动器可见" w={64}>
                <Switch
                  checked={current().visible}
                  label="启动器可见"
                  onChange={(next) => patch({ visible: next })}
                />
              </FormRow>
              <Text class="text-[11px] leading-[16px] text-ink-3">在 ⌥Space 搜索中显示</Text>
            </View>
          </If>
        </View>

        {/* 运行历史 */}
        <View class="shrink-0 border-b border-border px-3.5 py-2">
          <View class="flex-row items-center gap-2">
            <SecLabel text="运行历史" />
            <Text class="text-[11px] leading-[16px] text-success">{`成功 ${runs().filter((r) => r.code === 0).length}`}</Text>
            <Text class="text-[11px] leading-[16px] text-ink-3">/</Text>
            <Text class="text-[11px] leading-[16px] text-destructive">{`失败 ${runs().filter((r) => r.code !== 0).length}`}</Text>
            <View class="flex-1" />
            <BtnText
              label="清空历史"
              tone="danger"
              onPress={() => {
                history.set(history().filter((record) => record.actionId !== current().id));
                saveHistory();
                notice.set("已清空当前动作的历史");
              }}
            />
          </View>
          <View class="mt-1">
            <MiniHead
              cols={[
                { label: "时间", w: 96 },
                { label: "动作" },
                { label: "exit 码", w: 64 },
                { label: "时长", w: 64 },
              ]}
            />
            <Each of={runs().slice(0, HISTORY_LIMIT)} key={(record) => record.id}>
              {(record) => (
                <View class="flex-row items-center border-b border-border">
                  <View class="w-[96px] px-2 py-[3px]">
                    <Text class="font-mono text-[11px] leading-[19px] text-ink-2">{stampOf(record().at)}</Text>
                  </View>
                  <View class="flex-1 px-2 py-[3px]">
                    <Text class="text-[11px] leading-[19px] text-foreground" style={{ numberOfLines: 1 }}>
                      {record().actionName}
                    </Text>
                  </View>
                  <View class="w-[64px] px-2 py-[3px]">
                    <Text
                      class="font-mono text-[11px] leading-[19px]"
                      classList={{
                        "text-success": record().code === 0,
                        "text-destructive": record().code !== 0,
                      }}
                    >
                      {record().code ?? "signal"}
                    </Text>
                  </View>
                  <View class="w-[64px] px-2 py-[3px]">
                    <Text class="text-[11px] leading-[19px] text-ink-2">{`${(record().duration / 1000).toFixed(1)} s`}</Text>
                  </View>
                </View>
              )}
            </Each>
            <If when={runs().length === 0}>
              <Text class="py-1 text-[11px] leading-[16px] text-ink-3">
                {`空态：运行一次后这里会显示最近 ${HISTORY_LIMIT} 条记录`}
              </Text>
            </If>
          </View>
        </View>

        {/* 输出 */}
        <View class="flex-1 flex-col px-3.5 py-2">
          <View class="flex-row items-center gap-2">
            <SecLabel text="输出" />
            <Text class="text-[11px] leading-[16px] text-ink-3">
              {`stdout ${lineCount(stdout())} 行 / stderr ${lineCount(stderr())} 行${exitCode() === null ? "" : ` · exit ${exitCode()}`}`}
            </Text>
            <View class="flex-1" />
            <BtnText label="复制输出" onPress={() => void copyOutput()} testID="quick-copy" />
          </View>
          <Scroll class="mt-1 flex-1 rounded-[6px] border border-border bg-[#1C1C1A] px-2.5 py-2">
            <Text class="font-mono text-[11px] leading-[17px] text-[#F2EFE9]">
              {stdout() ||
                (current().kind === "url" ? "打开 URL 不产生输出。" : "点「运行」执行；输出会实时出现在这里。")}
            </Text>
            <If when={stderr()}>
              <Text class="mt-1 font-mono text-[11px] leading-[17px] text-[#E39A8B]">{stderr()}</Text>
            </If>
          </Scroll>
        </View>

        <StatusBar
          left={`${current().kind.toUpperCase()} · ${current().cwd || "—"}${
            lastRun() ? ` · 最近 exit ${lastRun()?.code ?? "signal"}` : ""
          }`}
          right={
            <View class="flex-row items-center gap-1.5">
              <If when={notice()}>
                <Pill text={notice()} tone="acc" />
              </If>
              <Text class="text-[11px] leading-[16px] text-ink-3">{`${hintOf("mod+shift+r")} 快速运行`}</Text>
            </View>
          }
        />
      </View>
    </View>
  );
}
