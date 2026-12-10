// HTTP 抓包：真实本地代理（Rust 线程监听 127.0.0.1），记录明文 HTTP 请求与响应。
// HTTPS 通过 CONNECT 隧道记录目标主机，但当前不解密内容；界面会明确标出这一点。
import { Scroll, Text, View, effect, signal } from "nsh";
import { Input } from "nsh/base";
import type { CaptureEntry, CapturePending, CaptureRule, PluginContext, Qingqi } from "../../src/sdk/types";
import { EmptyState, Segmented, StatusBar, TextButton, Toggle } from "../../src/ui/Controls";
import { control } from "../../src/ui/theme";

const FILTERS = [
  { id: "all", label: "全部" },
  { id: "xhr", label: "XHR" },
  { id: "doc", label: "文档" },
  { id: "media", label: "媒体" },
  { id: "error", label: "错误" },
];

function formatSize(bytes: number): string {
  if (bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 一条请求行：树状与列表共用，`showHost` 决定是否显示域名列。 */
function RequestRow(props: { entry: CaptureEntry; showHost: boolean; active: boolean; onSelect: () => void }) {
  const entry = () => props.entry;
  return (
    <View
      testID={`capture-${props.entry.id}`}
      class="flex-row items-center border-b border-border px-3 py-1.5"
      classList={{ "bg-[#FBEAE8]": props.active, "bg-transparent": !props.active }}
      onPress={props.onSelect}
    >
      <Text
        class="w-14 text-[10px] font-semibold"
        classList={{
          "text-primary": entry().method === "GET",
          "text-success": entry().method === "POST",
          "text-destructive": entry().method === "DELETE",
          "text-warning":
            entry().method !== "GET" && entry().method !== "POST" && entry().method !== "DELETE",
        }}
      >
        {entry().method}
      </Text>
      <If when={props.showHost}>
        <Text class="w-36 text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
          {entry().host}
        </Text>
      </If>
      <Text class="flex-1 font-mono text-[11px] text-ink-2" style={{ numberOfLines: 1 }}>
        {entry().path}
      </Text>
      <Text
        class="w-12 text-right text-[11px]"
        classList={{
          "text-destructive": entry().status >= 400 || entry().status === 0,
          "text-success": entry().status < 400 && entry().status > 0,
          "text-ink-3": entry().status === 0,
        }}
      >
        {entry().status || "ERR"}
      </Text>
      <Text class="w-16 text-right text-[10px] text-ink-3">{formatSize(entry().size)}</Text>
      <Text class="w-14 text-right text-[10px] text-ink-3">{entry().timeMs}ms</Text>
    </View>
  );
}

function headerLines(raw: string): { name: string; value: string }[] {
  return raw
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.includes(":"))
    .map((line) => {
      const index = line.indexOf(":");
      return { name: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
    });
}

function harOf(entries: CaptureEntry[]) {
  return {
    log: {
      version: "1.2",
      creator: { name: "青柒", version: "0.9.2" },
      entries: entries.map((entry) => {
        const url = `${entry.scheme}://${entry.host}${entry.path}`;
        return {
          startedDateTime: new Date().toISOString(),
          time: entry.timeMs,
          request: {
            method: entry.method,
            url,
            httpVersion: "HTTP/1.1",
            headers: headerLines(entry.requestHeaders),
            queryString: [],
            cookies: [],
            headersSize: -1,
            bodySize: entry.requestBody.length,
          },
          response: {
            status: entry.status,
            statusText: "",
            httpVersion: "HTTP/1.1",
            headers: headerLines(entry.responseHeaders),
            cookies: [],
            content: { size: entry.size, mimeType: "text/plain", text: entry.responseBody },
            redirectURL: "",
            headersSize: -1,
            bodySize: entry.size,
          },
          cache: {},
          timings: { send: 0, wait: entry.timeMs, receive: 0 },
        };
      }),
    },
  };
}

export function HttpCapture(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;
  const recording = signal(false);
  const port = signal(8899);
  const systemProxy = signal(false);
  const entries = signal<CaptureEntry[]>([]);
  const selectedId = signal(0);
  const filter = signal("all");
  const hostFilter = signal("");
  const detailTab = signal("request");
  const notice = signal("");
  const proxyError = signal("");
  /** 请求列表形态（设计稿 s24）：树状按域名聚合，列表按时间平铺。 */
  const layout = signal<"tree" | "list">("tree");
  /** 折叠的域名。 */
  const collapsed = signal<string[]>([]);

  // ── 规则层（设计稿 s06c）：断点 / 重写 / Mock / 拦截 / 弱网 / 重放 ──
  /** 规则面板是否打开。 */
  const rulesOpen = signal(false);
  /** 当前规则页签。 */
  const ruleTab = signal<"breakpoint" | "rewrite" | "mock" | "block" | "delay" | "replay">("breakpoint");
  /** 引擎里现存的全部规则。 */
  const rules = signal<CaptureRule[]>([]);
  /** 被断点挂起、等待处置的请求。 */
  const held = signal<CapturePending[]>([]);
  /** 当前弱网延迟（毫秒）。 */
  const delayMs = signal(0);
  /** 新建规则的表单草稿。 */
  const draftPattern = signal("");
  const draftMethod = signal("");
  const draftTarget = signal("http://127.0.0.1:3000");
  const draftStatus = signal("200");
  const draftBody = signal('{"code":0}');
  /** 重放参数与进度。 */
  const replayCount = signal("10");
  const replayGap = signal("500");
  const replayState = signal("");

  const refresh = async () => {
    try {
      const status = await qingqi.engines.capture.status();
      recording.set(status.running);
      if (status.error) proxyError.set(status.error);
      const list = await qingqi.engines.capture.list();
      if (list.length !== entries().length) entries.set(list);
      // 挂起队列每次都要看：断点命中后界面要立刻弹出处置条。
      const waiting = await qingqi.engines.capture.pending();
      if (waiting.length !== held().length) held.set(waiting);
      if (rulesOpen()) {
        rules.set(await qingqi.engines.capture.rules());
        delayMs.set(await qingqi.engines.capture.delay());
      }
    } catch (error) {
      proxyError.set(`抓包模块不可用：${String(error)}`);
    }
  };

  effect(() => {
    // 端口与「是否接管系统代理」记在插件自己的 store 里，跟包走。
    void qingqi.store.get("port").then((value) => {
      if (typeof value === "number" && value > 0) port.set(value);
    });
    void qingqi.store.get("systemProxy").then((value) => {
      if (typeof value === "boolean") systemProxy.set(value);
    });
    void refresh();
    const timer = setInterval(() => void refresh(), 800);
    return () => clearInterval(timer);
  });

  const toggleRecording = async () => {
    if (recording()) {
      await qingqi.engines.capture.stop();
      notice.set("已停止代理，记录保留");
    } else {
      const status = await qingqi.engines.capture.start(port());
      if (!status.running) {
        proxyError.set(status.error || "代理启动失败");
        notice.set("代理启动失败");
      } else {
        proxyError.set("");
        // 端口被占用时 Rust 会顺延到相邻空闲端口，界面要显示实际监听值。
        port.set(status.port);
        notice.set(`代理已监听 127.0.0.1:${status.port}`);
      }
    }
    await refresh();
  };

  const toggleSystemProxy = async () => {
    const next = !systemProxy();
    const enable = next;
    const actions = enable
      ? [
          ["-setwebproxy", "Wi-Fi", "127.0.0.1", String(port())],
          ["-setsecurewebproxy", "Wi-Fi", "127.0.0.1", String(port())],
        ]
      : [
          ["-setwebproxystate", "Wi-Fi", "off"],
          ["-setsecurewebproxystate", "Wi-Fi", "off"],
        ];
    try {
      for (const args of actions) {
        await qingqi.proc.run("networksetup", args, { timeoutMs: 5000 });
      }
      systemProxy.set(next);
      await qingqi.store.set("systemProxy", next);
      await qingqi.store.set("port", port());
      notice.set(enable ? "系统代理已指向本机抓包端口" : "系统代理已关闭");
    } catch {
      systemProxy.set(false);
      notice.set("自动配置系统代理失败；请在「系统设置 › 网络 › 代理」中手动指向 127.0.0.1:" + port());
    }
  };

  const visible = () => {
    const host = hostFilter().trim().toLowerCase();
    return entries().filter((entry) => {
      const hostOk = !host || entry.host.toLowerCase().includes(host) || entry.path.toLowerCase().includes(host);
      const kindOk =
        filter() === "all"
          ? true
          : filter() === "error"
            ? entry.status >= 400 || entry.status === 0
            : filter() === "xhr"
              ? /\/v\d|json|api/i.test(entry.path)
              : filter() === "doc"
                ? /html|text|xml/i.test(entry.responseHeaders)
                : /image|video|audio|font|css|js/i.test(entry.path + entry.responseHeaders);
      return hostOk && kindOk;
    });
  };

  const current = (): CaptureEntry | undefined => {
    const list = visible();
    return list.find((entry) => entry.id === selectedId()) ?? list[0];
  };

  /**
   * 按域名聚合（设计稿 s24）：保持抓包顺序，组头计数即该域名过滤后的条数。
   * 聚合只做展示分组，不改变 `visible()` 的顺序与选中逻辑。
   */
  const groups = (): { host: string; items: CaptureEntry[] }[] => {
    const order: string[] = [];
    const map = new Map<string, CaptureEntry[]>();
    for (const entry of visible()) {
      const bucket = map.get(entry.host);
      if (bucket) bucket.push(entry);
      else {
        map.set(entry.host, [entry]);
        order.push(entry.host);
      }
    }
    return order.map((host) => ({ host, items: map.get(host) ?? [] }));
  };

  const toggleGroup = (host: string) => {
    collapsed.update((list) => (list.includes(host) ? list.filter((item) => item !== host) : [...list, host]));
  };

  const isCollapsed = (host: string) => collapsed().includes(host);

  /** 树状 / 列表切换：两条路都只是「同一份 visible() 的两种排布」。 */
  const setLayout = (next: "tree" | "list") => {
    layout.set(next);
    notice.set(next === "tree" ? "按域名聚合" : "按抓包顺序平铺");
  };

  const countOf = (kind: string) =>
    entries().filter((entry) =>
      kind === "all"
        ? true
        : kind === "error"
          ? entry.status >= 400 || entry.status === 0
          : kind === "xhr"
            ? /\/v\d|json|api/i.test(entry.path)
            : kind === "doc"
              ? /html|text|xml/i.test(entry.responseHeaders)
              : /image|video|audio|font|css|js/i.test(entry.path + entry.responseHeaders)
    ).length;

  const copyProxy = async () => {
    await qingqi.clipboard.writeText(`127.0.0.1:${port()}`);
    notice.set("已复制代理地址");
  };

  const copyCurl = async () => {
    const entry = current();
    if (!entry) return;
    const url = `${entry.scheme}://${entry.host}${entry.path}`;
    const command = `curl -X ${entry.method} '${url}'`;
    await qingqi.clipboard.writeText(command);
    notice.set("已复制 cURL");
  };

  const exportHar = async () => {
    const list = entries();
    if (!list.length) {
      notice.set("没有可导出的记录");
      return;
    }
    try {
      const dir = (await qingqi.app.paths()).downloads;
      await qingqi.fs.mkdir(dir);
      const target = `${dir}/qingqi-capture-${Date.now()}.har`;
      await qingqi.fs.write(target, JSON.stringify(harOf(list), null, 2));
      notice.set(`已导出 ${target}`);
    } catch (error) {
      notice.set(`导出失败：${String(error)}`);
    }
  };

  const clear = async () => {
    await qingqi.engines.capture.clear();
    entries.set([]);
    selectedId.set(0);
    notice.set("已清空记录");
  };

  // ── 规则层动作（设计稿 s06c） ──

  /** 按类型列出规则，面板每个页签只看自己那一种。 */
  const rulesOf = (kind: string) => rules().filter((rule) => rule.kind === kind);

  /** 打开面板时同步一次规则与弱网延迟。 */
  const openRules = async () => {
    rulesOpen.set(true);
    try {
      rules.set(await qingqi.engines.capture.rules());
      delayMs.set(await qingqi.engines.capture.delay());
    } catch (error) {
      notice.set(`读取规则失败：${String(error)}`);
    }
  };

  const closeRules = () => rulesOpen.set(false);

  /** 新增一条规则；表单字段按类型取用，未用到的留默认值。 */
  const addRule = async (kind: "breakpoint" | "rewrite" | "mock" | "block") => {
    const pattern = draftPattern().trim() || "*";
    try {
      const created = await qingqi.engines.capture.addRule({
        kind,
        pattern,
        method: draftMethod().trim(),
        status: kind === "mock" ? Number(draftStatus()) || 200 : 0,
        body: kind === "mock" ? draftBody() : "",
        target: kind === "rewrite" ? draftTarget().trim() : "",
      });
      rules.set(await qingqi.engines.capture.rules());
      notice.set(`已添加规则 #${created.id}：${pattern}`);
    } catch (error) {
      notice.set(`添加规则失败：${String(error)}`);
    }
  };

  /** 清空全部规则（连同被挂起的请求一起放行）。 */
  const clearRules = async () => {
    await qingqi.engines.capture.clearRules();
    rules.set(await qingqi.engines.capture.rules());
    held.set(await qingqi.engines.capture.pending());
    notice.set("已清空全部规则");
  };

  const toggleRule = async (rule: CaptureRule) => {
    await qingqi.engines.capture.toggleRule(rule.id, !rule.enabled);
    rules.set(await qingqi.engines.capture.rules());
  };

  const removeRule = async (rule: CaptureRule) => {
    await qingqi.engines.capture.removeRule(rule.id);
    rules.set(await qingqi.engines.capture.rules());
    notice.set(`已删除规则 #${rule.id}`);
  };

  /** 处置被挂起的请求：放行 / 中断 / 用自定义回包顶替。 */
  const decide = async (item: CapturePending, action: "continue" | "abort" | "mock") => {
    await qingqi.engines.capture.decide(item.id, {
      action,
      status: action === "mock" ? Number(draftStatus()) || 200 : 0,
      body: action === "mock" ? draftBody() : "",
    });
    held.set(await qingqi.engines.capture.pending());
    notice.set(
      action === "continue" ? "已放行该请求" : action === "abort" ? "已中断该请求" : "已用改写回包顶替"
    );
  };

  /** 弱网预设：延迟毫秒，0 表示关闭。 */
  const setDelay = async (ms: number) => {
    await qingqi.engines.capture.setDelay(ms);
    delayMs.set(await qingqi.engines.capture.delay());
    notice.set(ms > 0 ? `弱网延迟 ${ms} ms` : "已关闭弱网");
  };

  /** 重放当前选中的请求若干次，间隔按毫秒计（继续用宿主 HTTP 客户端发）。 */
  const replay = async () => {
    const entry = current();
    if (!entry) {
      notice.set("先选中一条请求再重放");
      return;
    }
    const total = Math.max(1, Math.min(100, Number(replayCount()) || 1));
    const gap = Math.max(0, Math.min(10_000, Number(replayGap()) || 0));
    const headers: Record<string, string> = {};
    for (const line of headerLines(entry.requestHeaders)) {
      const name = line.name.toLowerCase();
      if (name === "host" || name === "connection" || name === "content-length" || name === "proxy-connection") {
        continue;
      }
      headers[line.name] = line.value;
    }
    replayState.set(`重放中 0/${total}`);
    let ok = 0;
    for (let index = 0; index < total; index += 1) {
      try {
        const response = await qingqi.net.request({
          url: `${entry.scheme}://${entry.host}${entry.path}`,
          method: entry.method,
          headers,
          body: entry.requestBody || undefined,
          timeoutMs: 20_000,
        });
        if (response.status > 0 && response.status < 500) ok += 1;
      } catch {
        // 单次失败不影响后续重放，最终按成功数报出。
      }
      replayState.set(`重放中 ${index + 1}/${total}`);
      if (gap > 0 && index + 1 < total) await new Promise((done) => setTimeout(done, gap));
    }
    replayState.set(`重放完成：${ok}/${total} 次成功`);
    notice.set(`重放完成：${ok}/${total} 次成功`);
  };

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-col bg-background">
        <View class="flex-row items-center gap-3 border-b border-border px-4 py-2.5">
          <Text
            class="text-[11px]"
            classList={{ "text-primary": recording(), "text-ink-3": !recording() }}
            onPress={toggleRecording}
          >
            {recording() ? "■ 停止代理" : "▶ 启动代理"}
          </Text>
          <Text
            class="text-[11px]"
            classList={{ "text-primary": systemProxy(), "text-ink-3": !systemProxy() }}
            onPress={toggleSystemProxy}
          >
            {systemProxy() ? "● 系统代理已指向本机" : "○ 系统代理未接管"}
          </Text>
          <Text class="text-[11px] text-warning">HTTPS 仅记录隧道，不解密</Text>
          <View
            testID="capture-rules-open"
            class="rounded-(--radius-control) border border-border px-2 py-0.5"
            onPress={openRules}
          >
            <Text class="text-[10px] text-ink-2">规则 {rules().length} 条</Text>
          </View>
          <View
            testID="capture-delay-open"
            class="rounded-(--radius-control) border border-border px-2 py-0.5"
            onPress={openRules}
          >
            <Text class="text-[10px] text-ink-2">{delayMs() > 0 ? `弱网 ${delayMs()} ms` : "弱网 关闭"}</Text>
          </View>
          <If when={held().length > 0}>
            <Text
              testID="capture-held"
              class="rounded-(--radius-control) bg-[#FBF3E6] px-2 py-0.5 text-[10px] text-warning"
              onPress={openRules}
            >
              {`${held().length} 条请求已断点暂停`}
            </Text>
          </If>
          <View class="flex-1" />
          <Text class="text-[10px] text-ink-3">端口</Text>
          <Input
            value={String(port())}
            onChange={({ value }) => {
              const next = Number(value);
              if (next >= 1024 && next <= 65535) port.set(next);
            }}
            class="w-16 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
            testID="capture-port"
          />
          <TextButton label="复制地址" tone="muted" onPress={copyProxy} />
          <TextButton label="导出 HAR" tone="muted" onPress={exportHar} />
          <TextButton label="清空" tone="danger" onPress={clear} />
        </View>

        <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
          <Each of={FILTERS} key={(f) => f.id}>
            {(f) => (
              <Text
                class="text-[11px]"
                classList={{
                  "font-semibold text-primary": filter() === f().id,
                  "text-ink-2": filter() !== f().id,
                }}
                onPress={() => filter.set(f().id)}
              >
                {f().label} {countOf(f().id)}
              </Text>
            )}
          </Each>
          <View class="flex-1" />
          {/* 树状 / 列表切换（设计稿 s24） */}
          <Each of={[["tree", "树状"], ["list", "列表"]] as ["tree" | "list", string][]} key={(pair) => pair[0]}>
            {(pair) => (
              <Text
                testID={`layout-${pair()[0]}`}
                class="text-[10px]"
                classList={{
                  "font-semibold text-primary": layout() === pair()[0],
                  "text-ink-3": layout() !== pair()[0],
                }}
                onPress={() => setLayout(pair()[0])}
              >
                {pair()[1]}
              </Text>
            )}
          </Each>
          <Input
            value={hostFilter()}
            onChange={({ value }) => hostFilter.set(value)}
            placeholder="Host 过滤"
            class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
          />
          <TextButton label="清空过滤" tone="muted" onPress={() => hostFilter.set("")} />
        </View>

        <View class="flex-1 flex-row">
          <View class="flex-1 flex-col">
          <View class="flex-row border-b border-border bg-secondary px-3 py-1.5">
            <Text class="w-14 text-[10px] text-ink-3">方法</Text>
            <If when={layout() === "list"}>
              <Text class="w-36 text-[10px] text-ink-3">域名</Text>
            </If>
            <Text class="flex-1 text-[10px] text-ink-3">路径</Text>
            <Text class="w-12 text-right text-[10px] text-ink-3">状态</Text>
            <Text class="w-16 text-right text-[10px] text-ink-3">大小</Text>
            <Text class="w-14 text-right text-[10px] text-ink-3">耗时</Text>
          </View>
          <Scroll class="flex-1">
            <If when={visible().length === 0}>
              <EmptyState
                symbol="◎"
                title={entries().length ? "当前过滤没有匹配" : "还没有捕获到请求"}
                hint={`点「启动代理」，然后把应用或系统代理指向 127.0.0.1:${port()}；明文 HTTP 会显示在这里`}
              />
            </If>

            {/* 列表：按抓包顺序平铺（设计稿 s06 原形态）。 */}
            <If when={layout() === "list"}>
              <Each of={visible().slice(0, 300)} key={(entry) => entry.id}>
                {(entry) => (
                  <RequestRow
                    entry={entry()}
                    showHost
                    active={current()?.id === entry().id}
                    onSelect={() => selectedId.set(entry().id)}
                  />
                )}
              </Each>
            </If>

            {/* 树状：按域名聚合，组头可折叠（设计稿 s24）。 */}
            <If when={layout() === "tree"}>
              <Each of={groups()} key={(group) => group.host}>
                {(group) => (
                  <View>
                    <View
                      testID={`capture-group-${group().host}`}
                      class="flex-row items-center gap-1.5 border-b border-border bg-secondary/70 px-3 py-1.5"
                      onPress={() => toggleGroup(group().host)}
                    >
                      <Text class="text-[10px] text-ink-3">{isCollapsed(group().host) ? "›" : "⌄"}</Text>
                      <Text class="text-[11px] font-semibold text-foreground">{group().host}</Text>
                      <Text class="text-[10px] text-ink-3">{group().items.length}</Text>
                      <View class="flex-1" />
                      <If when={isCollapsed(group().host)}>
                        <Text class="text-[10px] text-ink-3">已折叠 · 点击展开</Text>
                      </If>
                    </View>
                    <If when={!isCollapsed(group().host)}>
                      <Each of={group().items.slice(0, 300)} key={(entry) => entry.id}>
                        {(entry) => (
                          <RequestRow
                            entry={entry()}
                            showHost={false}
                            active={current()?.id === entry().id}
                            onSelect={() => selectedId.set(entry().id)}
                          />
                        )}
                      </Each>
                    </If>
                  </View>
                )}
              </Each>
            </If>
          </Scroll>
          <View class="flex-row items-center border-t border-border px-3 py-2">
            <Text class="text-[10px] text-ink-3">
              {layout() === "tree"
                ? `${groups().length} 个域名 · ${visible().length} 条请求`
                : `${visible().length} / ${entries().length} 条`}{" "}
              · 最多保留 1000 条
            </Text>
            <View class="flex-1" />
            <Text class="text-[10px] text-ink-3">
              {proxyError() ? proxyError() : layout() === "tree" ? "按域名聚合" : "按抓包顺序"}
            </Text>
          </View>
          </View>

          <View class="w-[36%] flex-col border-l border-border">
            <View class="flex-row items-center gap-3 border-b border-border px-3 py-2">
              <Each of={["request", "response", "headers", "curl"]} key={(t) => t}>
                {(t) => (
                  <Text
                    class="text-[10px]"
                    classList={{
                      "font-semibold text-primary": detailTab() === t(),
                      "text-ink-2": detailTab() !== t(),
                    }}
                    onPress={() => detailTab.set(t())}
                  >
                    {t() === "request" ? "请求" : t() === "response" ? "响应" : t() === "headers" ? "Headers" : "构造"}
                  </Text>
                )}
              </Each>
              <View class="flex-1" />
              <TextButton label="复制 cURL" onPress={copyCurl} />
            </View>
            <Scroll class="flex-1 px-3 py-2">
              <If when={current()}>
                {(entry) => (
                  <View class="gap-2">
                    <View class="flex-row gap-2">
                      <Text class="w-14 text-[10px] text-ink-3">概览</Text>
                      <Text class="flex-1 text-[10px] text-ink-2">
                        {entry().scheme.toUpperCase()} · {entry().method} · {entry().host}
                      </Text>
                    </View>
                    <If when={entry().note}>
                      <Text class="rounded-(--radius-control) bg-[#FBF3E6] px-2 py-1 text-[10px] text-warning">
                        {entry().note}
                      </Text>
                    </If>
                    <If when={detailTab() === "request"}>
                      <Text class="text-[10px] text-ink-3">请求头</Text>
                      <Text class="font-mono text-[10px] leading-4 text-foreground">
                        {entry().requestHeaders}
                      </Text>
                      <If when={entry().requestBody}>
                        <Text class="mt-1 text-[10px] text-ink-3">请求体</Text>
                        <Text class="font-mono text-[10px] leading-4 text-foreground">{entry().requestBody}</Text>
                      </If>
                    </If>
                    <If when={detailTab() === "response"}>
                      <Text class="text-[10px] text-ink-3">响应体预览</Text>
                      <Text class="font-mono text-[10px] leading-4 text-foreground">
                        {entry().responseBody || "（空，或为二进制内容）"}
                      </Text>
                    </If>
                    <If when={detailTab() === "headers"}>
                      <Text class="text-[10px] text-ink-3">响应头</Text>
                      <Text class="font-mono text-[10px] leading-4 text-foreground">
                        {entry().responseHeaders || "（无）"}
                      </Text>
                    </If>
                    <If when={detailTab() === "curl"}>
                      <Text class="text-[10px] text-ink-3">复现命令</Text>
                      <Text class="font-mono text-[10px] leading-4 text-foreground">
                        {`curl -X ${entry().method} '${entry().scheme}://${entry().host}${entry().path}'`}
                      </Text>
                      <Text class="mt-2 text-[10px] text-ink-3">
                        HTTPS 请求没有解密内容，只能复现目标地址。
                      </Text>
                    </If>
                  </View>
                )}
              </If>
              <If when={!current()}>
                <EmptyState symbol="→" title="选择一条请求查看详情" />
              </If>
            </Scroll>
          </View>
        </View>

        <StatusBar
          left={`${recording() ? "代理运行中" : "代理已停止"} · 127.0.0.1:${port()}`}
          center={<Text class="text-[10px] text-primary">{notice()}</Text>}
          right={`系统代理 ${systemProxy() ? "开启" : "关闭"} · HTTPS 隧道`}
        />
      </View>

      {/* 规则层弹层（设计稿 s06c）：断点 / 重写 / Map Local / 拦截 / 弱网 / 重放，全部落到 Rust 引擎。 */}
      <If when={rulesOpen()}>
        <View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
          class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
          onPress={closeRules}
        >
          <View
            testID="capture-rules"
            class="w-[720px] gap-3 rounded-[14px] border border-border bg-card p-[20px] shadow-2xl"
            onPress={() => {}}
          >
            <View class="flex-row items-center gap-2">
              <Text class="text-[15px] leading-[22px] font-semibold text-foreground">
                规则层 · 断点 / 重写 / Mock / 拦截 / 弱网
              </Text>
              <View class="flex-1" />
              <Text class="text-[10.5px] text-ink-3">esc 关闭</Text>
              <TextButton label="清空全部规则" tone="danger" onPress={() => void clearRules()} />
              <TextButton label="关闭" tone="muted" onPress={closeRules} />
            </View>

            <View class="flex-row items-center gap-3 border-b border-border pb-2">
              <Each
                of={
                  [
                    ["breakpoint", "断点"],
                    ["rewrite", "重写"],
                    ["mock", "Map Local"],
                    ["block", "拦截"],
                    ["delay", "弱网"],
                    ["replay", "重放"],
                  ] as ["breakpoint" | "rewrite" | "mock" | "block" | "delay" | "replay", string][]
                }
                key={(pair) => pair[0]}
              >
                {(pair) => (
                  <Text
                    testID={`rule-tab-${pair()[0]}`}
                    class="text-[11px]"
                    classList={{
                      "font-semibold text-primary": ruleTab() === pair()[0],
                      "text-ink-2": ruleTab() !== pair()[0],
                    }}
                    onPress={() => ruleTab.set(pair()[0])}
                  >
                    {pair()[1]}
                  </Text>
                )}
              </Each>
              <View class="flex-1" />
              <Text class="text-[10px] text-ink-3">规则只在本机生效 · 命中次数实时累计</Text>
            </View>

            {/* 新建规则：匹配串 + 方法 + 类型特有的字段。 */}
            <View class="flex-row items-center gap-2">
              <Input
                testID="rule-pattern"
                value={draftPattern()}
                onChange={({ value }) => draftPattern.set(value)}
                placeholder="*/v1/orders"
                class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
              />
              <Input
                testID="rule-method"
                value={draftMethod()}
                onChange={({ value }) => draftMethod.set(value.toUpperCase())}
                placeholder="方法（空=任意）"
                class="w-24 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
              />
              <If when={ruleTab() === "rewrite"}>
                <Input
                  testID="rule-target"
                  value={draftTarget()}
                  onChange={({ value }) => draftTarget.set(value)}
                  class="w-44 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] text-foreground"
                />
              </If>
              <If when={ruleTab() === "mock" || ruleTab() === "breakpoint"}>
                <Input
                  testID="rule-status"
                  value={draftStatus()}
                  onChange={({ value }) => draftStatus.set(value)}
                  class="w-14 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
                />
              </If>
              <TextButton
                label={
                  ruleTab() === "breakpoint"
                    ? "添加断点"
                    : ruleTab() === "rewrite"
                      ? "添加重写"
                      : ruleTab() === "mock"
                        ? "添加 Mock"
                        : ruleTab() === "block"
                          ? "添加拦截"
                          : "保存"
                }
                onPress={() => {
                  const tab = ruleTab();
                  if (tab === "breakpoint" || tab === "rewrite" || tab === "mock" || tab === "block") {
                    void addRule(tab);
                  }
                }}
              />
            </View>

            <If when={ruleTab() === "mock"}>
              <Input
                testID="rule-body"
                value={draftBody()}
                onChange={({ value }) => draftBody.set(value)}
                multiline
                placeholder='{"code":0}'
                class="h-[64px] rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10px] text-foreground"
              />
            </If>

            {/* 规则表：四种类型共用一张表，按页签过滤。 */}
            <If when={ruleTab() === "breakpoint" || ruleTab() === "rewrite" || ruleTab() === "mock" || ruleTab() === "block"}>
              <View class="gap-1">
                <View class="flex-row items-center gap-2 border-b border-border pb-1">
                  <Text class="w-10 text-[10px] text-ink-3">启用</Text>
                  <Text class="flex-1 text-[10px] text-ink-3">匹配 URL</Text>
                  <Text class="w-14 text-[10px] text-ink-3">方法</Text>
                  <Text class="w-24 text-[10px] text-ink-3">命中</Text>
                  <Text class="w-28 text-[10px] text-ink-3">动作</Text>
                </View>
                <If when={rulesOf(ruleTab()).length === 0}>
                  <Text class="py-3 text-[10.5px] text-ink-3">
                    还没有规则。填好匹配串后点上面的按钮新增。
                  </Text>
                </If>
                <Each of={rulesOf(ruleTab())} key={(rule) => rule.id}>
                  {(rule) => (
                    <View
                      testID={`rule-row-${rule().id}`}
                      class="flex-row items-center gap-2 border-b border-border py-1"
                    >
                      <Text
                        testID={`rule-toggle-${rule().id}`}
                        class="w-10 text-[11px]"
                        classList={{ "text-primary": rule().enabled, "text-ink-3": !rule().enabled }}
                        onPress={() => void toggleRule(rule())}
                      >
                        {rule().enabled ? "☑ 开" : "☐ 关"}
                      </Text>
                      <Text class="flex-1 font-mono text-[10.5px] text-foreground" style={{ numberOfLines: 1 }}>
                        {rule().kind === "rewrite"
                          ? `${rule().pattern} → ${rule().target}`
                          : rule().kind === "mock"
                            ? `${rule().pattern} → ${rule().status} ${rule().body}`
                            : rule().pattern}
                      </Text>
                      <Text class="w-14 text-[10px] text-ink-2">{rule().method || "任意"}</Text>
                      <Text class="w-24 text-[10px] text-ink-3">
                        {rule().hits > 0 ? `已命中 ${rule().hits} 次` : "待命中"}
                      </Text>
                      <View class="w-28 flex-row items-center gap-2">
                        <TextButton label="删除" tone="danger" onPress={() => void removeRule(rule())} />
                      </View>
                    </View>
                  )}
                </Each>
              </View>

              {/* 断点命中后在这里处置，超过 60 秒会自动放行。 */}
              <If when={ruleTab() === "breakpoint" && held().length > 0}>
                <View class="gap-1 rounded-(--radius-control) bg-[#FBF3E6] p-2">
                  <Each of={held()} key={(item) => item.id}>
                    {(item) => (
                      <View class="gap-1">
                        <Text class="font-mono text-[10.5px] text-warning">
                          {`${item().method} ${item().url}`}
                        </Text>
                        <View class="flex-row items-center gap-2">
                          <TextButton label="放行" onPress={() => void decide(item(), "continue")} />
                          <TextButton label="中断" tone="danger" onPress={() => void decide(item(), "abort")} />
                          <TextButton label="改写回包" tone="muted" onPress={() => void decide(item(), "mock")} />
                          <Text class="text-[10px] text-ink-3">60 秒未处置自动放行</Text>
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </If>

            {/* 弱网：延迟预设直接写进引擎，转发前统一 sleep。 */}
            <If when={ruleTab() === "delay"}>
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Each
                    of={
                      [
                        [0, "关闭"],
                        [300, "2G"],
                        [150, "3G"],
                        [40, "4G"],
                      ] as [number, string][]
                    }
                    key={(pair) => pair[0]}
                  >
                    {(pair) => (
                      <Text
                        testID={`delay-${pair()[0]}`}
                        class="rounded-(--radius-control) border border-border px-2.5 py-1 text-[10.5px]"
                        classList={{
                          "font-semibold text-primary": delayMs() === pair()[0],
                          "text-ink-2": delayMs() !== pair()[0],
                        }}
                        onPress={() => void setDelay(pair()[0])}
                      >
                        {pair()[1]}
                      </Text>
                    )}
                  </Each>
                  <View class="flex-1" />
                  <Text class="text-[10px] text-ink-3">{`当前：${delayMs() > 0 ? `${delayMs()} ms` : "未开启"}`}</Text>
                </View>
                <Text class="text-[10.5px] leading-[16px] text-ink-2">
                  延迟作用在转发前，所有命中代理的请求都按这个值排队；抓包记录里的耗时也会包含这段等待。
                </Text>
              </View>
            </If>

            {/* 重放：用宿主 HTTP 客户端按次数与间隔重发当前选中请求。 */}
            <If when={ruleTab() === "replay"}>
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Input
                    testID="replay-count"
                    value={replayCount()}
                    onChange={({ value }) => replayCount.set(value)}
                    class="w-16 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
                  />
                  <Text class="text-[10px] text-ink-3">次</Text>
                  <Input
                    testID="replay-gap"
                    value={replayGap()}
                    onChange={({ value }) => replayGap.set(value)}
                    class="w-20 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
                  />
                  <Text class="text-[10px] text-ink-3">ms 间隔</Text>
                  <TextButton label="开始重放" onPress={() => void replay()} />
                  <Text class="text-[10px] text-ink-2">{replayState()}</Text>
                </View>
                <Text class="text-[10.5px] leading-[16px] text-ink-2">
                  {current()
                    ? `目标：${current()?.method} ${current()?.scheme}://${current()?.host}${current()?.path}`
                    : "先在左侧列表里选一条请求，再来这里重放。"}
                </Text>
              </View>
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}
