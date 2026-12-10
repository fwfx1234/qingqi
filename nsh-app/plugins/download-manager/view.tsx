// 下载管理器：真下载（`qingqi.engines.download`：fetch + 真实落盘 + 进度事件），
// 布局照设计稿 09：批量粘贴、四态筛选、逐行进度与操作、底部汇总。
import { Scroll, Text, View, effect, signal } from "nsh";
import { Input } from "nsh/base";
import type { DownloadTask, PluginContext, Qingqi } from "../../src/sdk/types";
import { EmptyState, Segmented, StatusBar, TextButton, Toggle } from "../../src/ui/Controls";
import { control } from "../../src/ui/theme";

type Filter = "全部" | "进行中" | "已完成" | "失败";

const FILTERS: Filter[] = ["全部", "进行中", "已完成", "失败"];

/** 字节数 → `1.8 GB` 这种。 */
export function humanSize(bytes: number): string {
  if (!bytes || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

/** 速度 → `4.2 MB/s · 剩 2 分`。 */
export function speedLine(task: DownloadTask): string {
  if (task.status === "done") return "已完成";
  if (task.status === "failed") return task.error ? `失败：${task.error}` : "失败";
  if (task.status === "paused") return "已暂停";
  if (task.status === "queued") return "排队中";
  if (!task.speed) return "连接中…";
  const perSec = humanSize(task.speed);
  const left = task.total > 0 ? (task.total - task.received) / (task.speed || 1) : 0;
  const remain = left > 0
    ? left >= 60
      ? `剩 ${Math.ceil(left / 60)} 分`
      : `剩 ${Math.ceil(left)} 秒`
    : "";
  return `${perSec}/s${remain ? `  ·  ${remain}` : ""}`;
}

function percent(task: DownloadTask): number {
  if (task.total > 0) return Math.min(100, Math.round((task.received / task.total) * 100));
  return task.status === "done" ? 100 : 0;
}

function sizeLine(task: DownloadTask): string {
  const total = task.total > 0 ? humanSize(task.total) : "大小未知";
  if (task.status === "done") return humanSize(task.received);
  if (task.status === "queued") return total;
  return `${humanSize(task.received)} / ${total}`;
}

function matches(task: DownloadTask, filter: Filter): boolean {
  if (filter === "全部") return true;
  if (filter === "进行中") return task.status === "downloading" || task.status === "queued";
  if (filter === "已完成") return task.status === "done";
  return task.status === "failed";
}

export function DownloadManager(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;

  const rows = signal<DownloadTask[]>([]);
  const filter = signal<Filter>("全部");
  const input = signal("");
  const notice = signal("");
  const settingsOpen = signal(false);
  // 设置项统一存进宿主设置（跟用户走、跨窗口一致），引擎启动任务时读同一份值。
  const concurrency = signal(3);
  const speedLimit = signal(0);
  const targetDir = signal("~/Downloads/qingqi");
  const schedule = signal<"立即开始" | "夜间 22:00 – 06:00">("立即开始");
  const priority = signal<"高" | "普通" | "低">("普通");
  const proxy = signal("");
  const headers = signal("");

  /** 读一项设置并写回对应信号。 */
  const readSetting = async <T,>(key: string, apply: (value: T) => void) => {
    const value = await qingqi.settings.get<T>(key).catch(() => null);
    if (value !== null && value !== undefined) apply(value);
  };

  /** 写一项设置；失败只提示，不回滚输入（用户还在打字）。 */
  const writeSetting = async (key: string, value: unknown) => {
    try {
      await qingqi.settings.set(key, value);
    } catch (error) {
      notice.set(`保存设置失败：${(error as Error)?.message ?? String(error)}`);
    }
  };

  const refresh = () => {
    qingqi.engines.download.list().then((list) => rows.set(list), () => rows.set([]));
  };

  effect(() => {
    void readSetting<number>("downloadConcurrency", (value) => concurrency.set(value));
    void readSetting<number>("downloadSpeedLimit", (value) => speedLimit.set(value));
    void readSetting<string>("downloadDir", (value) => targetDir.set(value));
    void readSetting<"立即开始" | "夜间 22:00 – 06:00">("downloadSchedule", (value) => schedule.set(value));
    void readSetting<"高" | "普通" | "低">("downloadPriority", (value) => priority.set(value));
    void readSetting<string>("downloadProxy", (value) => proxy.set(value));
    void readSetting<string>("downloadHeaders", (value) => headers.set(value));
    refresh();
    const off = qingqi.engines.download.onProgress(() => refresh());
    return () => off();
  });

  const counts = (): Record<Filter, number> => ({
    全部: rows().length,
    进行中: rows().filter((t) => matches(t, "进行中")).length,
    已完成: rows().filter((t) => matches(t, "已完成")).length,
    失败: rows().filter((t) => matches(t, "失败")).length,
  });

  const visible = (): DownloadTask[] => rows().filter((t) => matches(t, filter()));

  const totalSpeed = () => rows().reduce((sum, t) => sum + (t.status === "downloading" ? t.speed : 0), 0);

  const addBatch = async () => {
    const urls = input()
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\//.test(line));
    if (!urls.length) {
      notice.set("没有可下载的链接（需要 http/https）");
      return;
    }
    notice.set(`正在添加 ${urls.length} 个任务…`);
    let added = 0;
    for (const url of urls) {
      try {
        const task = await qingqi.engines.download.add({ url, dir: targetDir(), priority: priority() });
        await qingqi.engines.download.start(task.id);
        added += 1;
      } catch (err) {
        notice.set(`添加失败：${(err as Error)?.message ?? err}`);
      }
    }
    input.set("");
    refresh();
    if (added) notice.set(`已加入 ${added} 个下载任务`);
  };

  const paste = async () => {
    const text = await qingqi.clipboard.readText().catch(() => "");
    if (!text) {
      notice.set("剪贴板里没有链接");
      return;
    }
    input.set(text);
    notice.set("已粘贴剪贴板内容");
  };

  const pauseAll = async () => {
    const active = rows().filter((t) => t.status === "downloading");
    for (const task of active) await qingqi.engines.download.pause(task.id).catch(() => undefined);
    refresh();
    notice.set(`已暂停 ${active.length} 个任务`);
  };

  const clearDone = async () => {
    const done = rows().filter((t) => t.status === "done");
    for (const task of done) await qingqi.engines.download.remove(task.id).catch(() => undefined);
    refresh();
    notice.set(`已清空 ${done.length} 个已完成任务`);
  };

  const toggleRow = async (task: DownloadTask) => {
    if (task.status === "downloading") await qingqi.engines.download.pause(task.id).catch(() => undefined);
    else if (task.status === "paused" || task.status === "failed") {
      await qingqi.engines.download.resume(task.id).catch(() => undefined);
    } else if (task.status === "queued") {
      await qingqi.engines.download.start(task.id).catch(() => undefined);
    }
    refresh();
  };

  const removeRow = async (task: DownloadTask) => {
    await qingqi.engines.download.remove(task.id, { deleteFile: false }).catch(() => undefined);
    refresh();
    notice.set(`已移除 ${task.name}`);
  };

  const openDir = async () => {
    const path = targetDir().replace("~", "");
    try {
      await qingqi.app.revealInFolder(path);
    } catch (err) {
      notice.set(`打不开目录：${(err as Error)?.message ?? err}`);
    }
  };

  return (
    <View class="flex-1 flex-col bg-background">
      {/* 顶部：批量输入 */}
      <View class="flex-row items-center gap-2 border-b border-border px-4 py-2.5">
        <Input
          value={input()}
          onChange={({ value }) => input.set(value)}
          multiline
          placeholder="粘贴下载链接，支持多行批量导入"
          class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11px] text-foreground"
        />
        <TextButton label="粘贴" tone="muted" onPress={paste} />
        <View class={control.button} onPress={addBatch}>
          <Text class="text-[11px] text-primary-foreground">开始下载</Text>
        </View>
        <TextButton label="设置" tone="muted" onPress={() => settingsOpen.set(!settingsOpen())} />
      </View>

      {/* 设置条：并发数与限速 */}
      <If when={settingsOpen()}>
        <View class="flex-row items-center gap-4 border-b border-border bg-muted px-4 py-2">
          <Text class="text-[10.5px] text-ink-3">并发数</Text>
          <Segmented
            options={[
              { value: "1", label: "1" },
              { value: "2", label: "2" },
              { value: "3", label: "3" },
              { value: "5", label: "5" },
            ]}
            value={String(concurrency())}
            onChange={(value) => {
              const next = Number(value);
              concurrency.set(next);
              void writeSetting("downloadConcurrency", next);
            }}
          />
          <Text class="text-[10.5px] text-ink-3">限速</Text>
          <Segmented
            options={[
              { value: "不限", label: "不限" },
              { value: "1", label: "1 MB/s" },
              { value: "5", label: "5 MB/s" },
            ]}
            value={String(speedLimit())}
            onChange={(value) => {
              const next = Number(value);
              speedLimit.set(next);
              void writeSetting("downloadSpeedLimit", next);
            }}
          />
        </View>

        {/* 设置面板（设计稿 s09b）：保存目录 / 计划任务 / 优先级 / 代理 / 全局请求头。 */}
        <Scroll class="max-h-[300px] shrink-0 border-b border-border bg-muted">
          <View class="gap-2 px-4 py-3">
            <View class="flex-row items-center gap-3">
              <Text class="w-24 text-[10.5px] text-ink-3">保存目录</Text>
              <Input
                testID="download-dir"
                value={targetDir()}
                onChange={({ value }) => targetDir.set(value)}
                onBlur={() => void writeSetting("downloadDir", targetDir())}
                class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
              />
              <TextButton label="打开目录" tone="muted" onPress={openDir} />
            </View>

            <View class="flex-row items-center gap-3">
              <Text class="w-24 text-[10.5px] text-ink-3">计划任务</Text>
              <Segmented
                options={[
                  { value: "立即开始", label: "立即开始" },
                  { value: "夜间 22:00 – 06:00", label: "夜间 22:00 – 06:00" },
                ]}
                value={schedule()}
                onChange={(value) => {
                  const next = value as "立即开始" | "夜间 22:00 – 06:00";
                  schedule.set(next);
                  void writeSetting("downloadSchedule", next);
                }}
              />
              <Text class="text-[10px] text-ink-3">到点自动开始 · 暂停/队列跨天延续</Text>
            </View>

            <View class="flex-row items-center gap-3">
              <Text class="w-24 text-[10.5px] text-ink-3">默认优先级</Text>
              <Segmented
                options={[
                  { value: "高", label: "高" },
                  { value: "普通", label: "普通" },
                  { value: "低", label: "低" },
                ]}
                value={priority()}
                onChange={(value) => {
                  const next = value as "高" | "普通" | "低";
                  priority.set(next);
                  void writeSetting("downloadPriority", next);
                }}
              />
              <Text class="text-[10px] text-ink-3">新任务按这个优先级排队</Text>
            </View>

            <View class="flex-row items-center gap-3">
              <Text class="w-24 text-[10.5px] text-ink-3">代理 URL</Text>
              <Input
                testID="download-proxy"
                value={proxy()}
                onChange={({ value }) => proxy.set(value)}
                onBlur={() => void writeSetting("downloadProxy", proxy())}
                placeholder="socks5://127.0.0.1:7890"
                class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
              />
              <Text class="text-[10px] text-ink-3">留空为直连</Text>
            </View>

            <View class="gap-1">
              <Text class="text-[10.5px] text-ink-3">全局请求头（一行一条 `Key: Value`）</Text>
              <Input
                testID="download-headers"
                value={headers()}
                onChange={({ value }) => headers.set(value)}
                onBlur={() => void writeSetting("downloadHeaders", headers())}
                multiline
                placeholder={"User-Agent: Mozilla/5.0 (Macintosh…)\nReferer: https://www.example.com/"}
                class="h-[64px] rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10.5px] text-foreground"
              />
            </View>

            <Text class="text-[10px] text-ink-3">修改即时生效 · 仅本机生效</Text>
          </View>
        </Scroll>
      </If>

      {/* 筛选行 */}
      <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
        <Each of={FILTERS} key={(f) => f}>
          {(f) => (
            <Text
              testID={`filter-${f()}`}
              class="text-[11px]"
              classList={{ "font-semibold text-primary": filter() === f(), "text-ink-2": filter() !== f() }}
              onPress={() => filter.set(f())}
            >
              {f()} {counts()[f()]}
            </Text>
          )}
        </Each>
        <View class="flex-1" />
        <TextButton label="全部暂停" tone="muted" onPress={pauseAll} />
        <TextButton label="清空已完成" tone="muted" onPress={clearDone} />
      </View>

      {/* 列表 */}
      <Scroll class="flex-1">
        <If when={visible().length === 0}>
          <View class="p-8">
            <EmptyState
              symbol="↓"
              title={rows().length === 0 ? "还没有下载任务" : `${filter()}里没有任务`}
              hint={rows().length === 0 ? "把链接粘到上面的输入框，按「开始下载」" : "换个筛选看看"}
            />
          </View>
        </If>
        <Each of={visible()} key={(t) => t.id}>
          {(t) => (
            <View
              testID={`task-${t().id}`}
              class="border-b border-border px-4 py-2.5"
              classList={{ "bg-[#FBEAE8]": t().status === "failed", "bg-transparent": t().status !== "failed" }}
            >
              <View class="flex-row items-center gap-2">
                <Text class="flex-1 text-[11.5px] font-medium text-foreground" style={{ numberOfLines: 1 }}>
                  {t().name}
                </Text>
                <Text
                  class="text-[10px]"
                  classList={{
                    "text-destructive": t().status === "failed",
                    "text-ink-2": t().status !== "failed",
                  }}
                  style={{ numberOfLines: 1 }}
                >
                  {speedLine(t())}
                </Text>
                <If when={t().status === "queued"}>
                  <Text class="text-[10px] text-primary" onPress={() => toggleRow(t())}>
                    置顶队列
                  </Text>
                </If>
              </View>

              <Text class="mt-0.5 text-[10px] text-ink-3" style={{ numberOfLines: 1 }}>
                {hostOf(t())}  ·  {sizeLine(t())}
              </Text>

              <View class="mt-1.5 flex-row items-center gap-2">
                <View class="h-[3px] flex-1 overflow-hidden rounded-full bg-muted">
                  <View
                    class="h-full rounded-full"
                    classList={{ "bg-destructive": t().status === "failed", "bg-primary": t().status !== "failed" }}
                    style={{ width: `${Math.max(1, percent(t()))}%` }}
                  />
                </View>
                <Text class="w-8 text-right text-[10px] text-ink-3">{percent(t())}%</Text>
                <View class="flex-row items-center gap-2">
                  <Text class="text-[10px] text-primary" onPress={() => toggleRow(t())}>
                    {actionLabel(t())}
                  </Text>
                  <If when={t().status === "done"}>
                    <Text class="text-[10px] text-ink-3" onPress={openDir}>
                      打开
                    </Text>
                  </If>
                  <If when={t().status === "failed"}>
                    <Text class="text-[10px] text-primary" onPress={() => toggleRow(t())}>
                      重试
                    </Text>
                  </If>
                  <Text class="text-[10px] text-ink-3" onPress={() => removeRow(t())}>
                    删除
                  </Text>
                </View>
              </View>
            </View>
          )}
        </Each>
      </Scroll>

      <StatusBar
        left={`${rows().length} 个任务  ·  ${counts().进行中} 进行中  ·  总速度 ${totalSpeed() ? humanSize(totalSpeed()) : "0 B"}/s`}
        right={notice() || `保存到 ${targetDir()}  ·  ${speedLimit() ? `${speedLimit()} MB 限速` : "不限速"}`}
      />
    </View>
  );
}

/** 任务来自哪个站。 */
function hostOf(task: DownloadTask): string {
  try {
    return new URL(task.url).host;
  } catch {
    return task.url.slice(0, 32);
  }
}

function actionLabel(task: DownloadTask): string {
  if (task.status === "downloading") return "暂停";
  if (task.status === "paused") return "继续";
  if (task.status === "queued") return "开始";
  if (task.status === "done") return "打开目录";
  return "重试";
}
