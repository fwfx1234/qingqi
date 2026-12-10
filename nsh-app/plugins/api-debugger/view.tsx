// API 调试器：真实发送 HTTP 请求，集合、参数、请求头、请求体、鉴权与环境变量都可编辑并持久化。
// 响应直接来自网络：状态码、耗时、大小、响应头与响应体都是真的。
import { Scroll, Storage, Text, View, effect, signal } from "nsh";
import { currentWindow } from "nsh/desktop";
import { Button, Input } from "nsh/base";
import { EmptyState, StatusBar, TextButton } from "../../src/ui/Controls";
import { control } from "../../src/ui/theme";
import type { ParsedCurl, PluginContext, Qingqi } from "../../src/sdk/types";

type KV = { key: string; value: string; enabled: boolean };
type Request = {
  id: string;
  name: string;
  group: string;
  method: string;
  url: string;
  params: KV[];
  headers: KV[];
  body: string;
  authMode: "none" | "bearer" | "basic";
  token: string;
  username: string;
  password: string;
};
type Response = {
  status: number;
  statusText: string;
  time: number;
  size: number;
  headers: KV[];
  body: string;
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];
const KEY = "qingqi.api.workspace.v2";

const DEFAULT_REQUESTS: Request[] = [
  {
    id: "r1",
    name: "订单列表",
    group: "订单服务",
    method: "GET",
    url: "https://api.staging.shop.com/v1/orders",
    params: [
      { key: "status", value: "paid", enabled: true },
      { key: "page", value: "1", enabled: true },
      { key: "sort", value: "created_at:desc", enabled: false },
    ],
    headers: [
      { key: "Accept", value: "application/json", enabled: true },
      { key: "X-Trace-Id", value: "qingqi", enabled: false },
    ],
    body: "",
    authMode: "none",
    token: "",
    username: "",
    password: "",
  },
  {
    id: "r2",
    name: "创建订单",
    group: "订单服务",
    method: "POST",
    url: "https://api.staging.shop.com/v1/orders",
    params: [],
    headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
    body: '{\n  "sku": "SKU-77",\n  "qty": 2\n}',
    authMode: "none",
    token: "",
    username: "",
    password: "",
  },
  {
    id: "r3",
    name: "订单详情",
    group: "订单服务",
    method: "GET",
    url: "https://api.staging.shop.com/v1/orders/20481",
    params: [],
    headers: [],
    body: "",
    authMode: "none",
    token: "",
    username: "",
    password: "",
  },
  {
    id: "r4",
    name: "更新订单状态",
    group: "订单服务",
    method: "PUT",
    url: "https://api.staging.shop.com/v1/orders/20481/status",
    params: [],
    headers: [{ key: "Content-Type", value: "application/json", enabled: true }],
    body: '{\n  "status": "shipped"\n}',
    authMode: "none",
    token: "",
    username: "",
    password: "",
  },
  {
    id: "r5",
    name: "当前用户",
    group: "用户中心",
    method: "GET",
    url: "https://api.staging.shop.com/v1/users/me",
    params: [],
    headers: [],
    body: "",
    authMode: "bearer",
    token: "{{token}}",
    username: "",
    password: "",
  },
];

function emptyRequest(id: string): Request {
  return {
    id,
    name: "新接口",
    group: "我的请求",
    method: "GET",
    url: "https://api.example.com/v1/resource",
    params: [],
    headers: [{ key: "Accept", value: "application/json", enabled: true }],
    body: "",
    authMode: "none",
    token: "",
    username: "",
    password: "",
  };
}

function interpolate(value: string, vars: KV[]): string {
  return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (whole, name: string) => {
    const found = vars.find((v) => v.enabled && v.key === name);
    return found ? found.value : whole;
  });
}

function byteLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function ApiDebugger(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;
  const win = currentWindow();
  const requests = signal<Request[]>(DEFAULT_REQUESTS);
  const selectedId = signal("r1");
  const filter = signal("");
  const tab = signal("params");
  const responseTab = signal("body");
  const response = signal<Response | null>(null);
  const sending = signal(false);
  const notice = signal("");
  const envName = signal("staging");
  const vars = signal<KV[]>([
    { key: "base_url", value: "https://api.staging.shop.com/v1", enabled: true },
    { key: "token", value: "", enabled: true },
    { key: "page", value: "1", enabled: true },
  ]);
  const loaded = signal(false);
  /** cURL 导入弹层（设计稿 s22）：粘贴 → 解析 → 预览 → 导入到集合。 */
  const importOpen = signal(false);
  const curlText = signal("");
  const curlParsed = signal<ParsedCurl | null>(null);
  const curlError = signal("");

  effect(() => {
    if (loaded()) return;
    loaded.set(true);
    Storage.getItem(KEY).then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as { requests?: Request[]; vars?: KV[]; envName?: string };
        if (Array.isArray(saved.requests) && saved.requests.length) {
          requests.set(saved.requests);
          selectedId.set(saved.requests[0].id);
        }
        if (Array.isArray(saved.vars)) vars.set(saved.vars);
        if (typeof saved.envName === "string") envName.set(saved.envName);
      } catch {
        // 损坏的工作区忽略。
      }
    });
  });

  const save = () => {
    Storage.setItem(
      KEY,
      JSON.stringify({ requests: requests(), vars: vars(), envName: envName() })
    ).catch(() => notice.set("保存失败"));
  };

  const current = (): Request => requests().find((r) => r.id === selectedId()) ?? requests()[0];
  const update = (patch: Partial<Request>) => {
    const id = selectedId();
    requests.update((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    save();
  };
  const updateParam = (index: number, patch: Partial<KV>) => {
    update({ params: current().params.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  };
  const updateHeader = (index: number, patch: Partial<KV>) => {
    update({ headers: current().headers.map((h, i) => (i === index ? { ...h, ...patch } : h)) });
  };

  const select = (r: Request) => {
    selectedId.set(r.id);
    response.set(null);
    tab.set("params");
    notice.set("");
  };

  const addRequest = () => {
    const req = emptyRequest(`r${Date.now()}`);
    requests.update((list) => [...list, req]);
    selectedId.set(req.id);
    save();
    notice.set("已新建接口");
  };

  const removeRequest = () => {
    if (requests().length <= 1) {
      notice.set("至少保留一个接口");
      return;
    }
    const id = selectedId();
    const rest = requests().filter((r) => r.id !== id);
    requests.set(rest);
    selectedId.set(rest[0].id);
    response.set(null);
    save();
    notice.set("已删除接口");
  };

  const buildUrl = (r: Request): string => {
    const raw = interpolate(r.url, vars());
    const query = r.params
      .filter((p) => p.enabled && p.key)
      .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(interpolate(p.value, vars()))}`)
      .join("&");
    if (!query) return raw;
    return `${raw}${raw.includes("?") ? "&" : "?"}${query}`;
  };

  const send = async () => {
    const r = current();
    if (!r.url.trim()) {
      notice.set("请填写请求地址");
      return;
    }
    const headers = new Headers();
    for (const h of r.headers) {
      if (h.enabled && h.key) headers.set(h.key, interpolate(h.value, vars()));
    }
    if (r.authMode === "bearer" && r.token) {
      headers.set("Authorization", `Bearer ${interpolate(r.token, vars())}`);
    } else if (r.authMode === "basic" && (r.username || r.password)) {
      headers.set("Authorization", `Basic ${btoa(`${r.username}:${r.password}`)}`);
    }
    const bodyText = interpolate(r.body, vars());
    if (bodyText && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    sending.set(true);
    notice.set("正在发送…");
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(buildUrl(r), {
        method: r.method,
        headers,
        body: r.method === "GET" || r.method === "HEAD" ? undefined : bodyText || undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      const list: KV[] = [];
      res.headers.forEach((value, key) => list.push({ key, value, enabled: true }));
      response.set({
        status: res.status,
        statusText: res.statusText,
        time: Date.now() - started,
        size: text.length,
        headers: list,
        body: text,
      });
      notice.set(`${res.status} ${res.statusText}`);
      responseTab.set("body");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      response.set(null);
      notice.set(message.includes("abort") ? "请求超时（30 秒）" : `请求失败：${message}`);
    } finally {
      clearTimeout(timer);
      sending.set(false);
    }
  };

  /** 打开 cURL 导入：有剪贴板内容就直接预填，省掉一次粘贴。 */
  const openImport = async () => {
    importOpen.set(true);
    curlParsed.set(null);
    curlError.set("");
    if (!curlText()) {
      const clip = await qingqi.clipboard.readText().catch(() => "");
      if (clip.trim().toLowerCase().startsWith("curl")) curlText.set(clip.trim());
    }
  };

  const closeImport = () => {
    importOpen.set(false);
    curlError.set("");
  };

  /** 解析在 Rust（`Curl.parse`）：引号、续行符、`-F`/`-b`/`-u` 都按 curl 语义处理。 */
  const parseCurl = async () => {
    if (!curlText().trim()) {
      curlError.set("先粘贴一条 cURL 命令");
      curlParsed.set(null);
      return;
    }
    try {
      const parsed = await qingqi.engines.api.parseCurl(curlText());
      curlParsed.set(parsed);
      curlError.set("");
    } catch (error) {
      curlParsed.set(null);
      curlError.set((error as Error)?.message ?? String(error));
    }
  };

  /** 把解析结果变成集合里的一条接口：查询串拆进参数，鉴权头还原成鉴权面板。 */
  const importCurl = () => {
    const parsed = curlParsed();
    if (!parsed) return;
    const [base, query = ""] = parsed.url.split("?", 2);
    const params: KV[] = query
      .split("&")
      .filter(Boolean)
      .map((pair) => {
        const [key, value = ""] = pair.split("=", 2);
        return { key: decodeURIComponent(key), value: decodeURIComponent(value), enabled: true };
      });
    const headers: KV[] = parsed.headers
      .filter((h) => !/^(authorization|cookie)$/i.test(h.key))
      .map((h) => ({ key: h.key, value: h.value, enabled: true }));
    const request: Request = {
      id: `r${Date.now()}`,
      name: `${parsed.method} ${parsed.path.split("?")[0]}`,
      group: "cURL 导入",
      method: parsed.method,
      url: base,
      params,
      headers,
      body: parsed.body,
      authMode: parsed.authType === "none" ? "none" : parsed.authType,
      token: parsed.authType === "bearer" ? parsed.authValue : "",
      username: "",
      password: "",
    };
    // basic 的 `user:pass` 拆成两个字段，方便在鉴权面板里改。
    if (parsed.authType === "basic" && parsed.authValue) {
      const raw = parsed.authValue.replace(/^Basic\s+/i, "");
      const decoded = (() => {
        try {
          return raw.includes(":") ? raw : atob(raw);
        } catch {
          return raw;
        }
      })();
      const [user, pass = ""] = decoded.split(":", 2);
      request.username = user;
      request.password = pass;
    }
    requests.update((list) => [...list, request]);
    selectedId.set(request.id);
    response.set(null);
    tab.set("params");
    save();
    importOpen.set(false);
    curlText.set("");
    curlParsed.set(null);
    notice.set(`已导入 ${request.method} ${request.name.replace(`${parsed.method} `, "")}`);
  };

  const grouped = () => {
    const q = filter().trim().toLowerCase();
    const list = requests().filter(
      (r) => !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.method.toLowerCase().includes(q)
    );
    const groups = [...new Set(list.map((r) => r.group))];
    return groups.map((group) => ({ group, items: list.filter((r) => r.group === group) }));
  };

  const formatResponse = () => {
    const res = response();
    if (!res) return;
    try {
      response.set({ ...res, body: JSON.stringify(JSON.parse(res.body), null, 2) });
      notice.set("响应已格式化");
    } catch {
      notice.set("响应不是 JSON，无法格式化");
    }
  };

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row bg-background">
        <View class="w-[24%] flex-col border-r border-border">
          <View class="px-3 py-3">
            <Input
              value={filter()}
              onChange={({ value }) => filter.set(value)}
              placeholder="筛选接口"
              class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1.5 text-[11px] text-foreground"
            />
            <View class="mt-2 flex-row items-center gap-3">
              <TextButton label="＋ 新建接口" onPress={addRequest} />
              <TextButton label="导入 cURL" tone="muted" onPress={openImport} />
              <TextButton label="删除" tone="muted" onPress={removeRequest} />
            </View>
          </View>
          <Scroll class="flex-1 px-2 pb-3">
            <Each of={grouped()} key={(g) => g.group}>
              {(g) => (
                <View class="mb-2">
                  <Text class="mb-1 px-2 text-[11px] font-semibold text-ink-2">
                    {g().group} {g().items.length}
                  </Text>
                  <Each of={g().items} key={(r) => r.id}>
                    {(r) => (
                      <View
                        testID={`req-${r().id}`}
                        class="mb-0.5 flex-row items-center gap-2 rounded-(--radius-control) px-2 py-1.5"
                        classList={{
                          "bg-accent": selectedId() === r().id,
                          "bg-transparent": selectedId() !== r().id,
                        }}
                        onPress={() => select(r())}
                      >
                        <Text
                          class="w-10 text-[9.5px] font-semibold"
                          classList={{
                            "text-primary": r().method === "GET",
                            "text-success": r().method === "POST",
                            "text-destructive": r().method === "DELETE",
                            "text-warning":
                              r().method !== "GET" && r().method !== "POST" && r().method !== "DELETE",
                          }}
                        >
                          {r().method}
                        </Text>
                        <Text class="flex-1 text-[11px] text-foreground" style={{ numberOfLines: 1 }}>
                          {r().name}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              )}
            </Each>
          </Scroll>
          <View class="border-t border-border px-3 py-2">
            <Text class="text-[10px] text-ink-3">
              {requests().length} 个接口 · 环境 {vars().filter((v) => v.enabled).length} 个变量
            </Text>
          </View>
        </View>

        <View class="flex-1 flex-col">
          <View class="flex-row items-center gap-2 border-b border-border px-4 py-3">
            <View class="rounded-(--radius-control) bg-accent px-2 py-1.5">
              <Text
                class="text-[11px] font-semibold text-primary"
                onPress={() => {
                  const next = METHODS[(METHODS.indexOf(current().method) + 1) % METHODS.length];
                  update({ method: next });
                }}
              >
                {current().method}
              </Text>
            </View>
            <Input
              value={current().url}
              onChange={({ value }) => update({ url: value })}
              onSubmit={send}
              testID="api-url"
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 font-mono text-[11px] text-foreground"
            />
            <Button onPress={send} class={control.button} disabled={sending()}>
              <Text class="text-primary-foreground">{sending() ? "发送中…" : "发送"}</Text>
            </Button>
          </View>

          <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
            <Each of={["params", "headers", "body", "auth", "script"]} key={(t) => t}>
              {(t) => (
                <Text
                  class="text-[11px]"
                  classList={{
                    "font-semibold text-primary": tab() === t(),
                    "text-ink-2": tab() !== t(),
                  }}
                  onPress={() => tab.set(t())}
                >
                  {t() === "params" ? "参数" : t() === "headers" ? "请求头" : t() === "body" ? "请求体" : t() === "auth" ? "鉴权" : "变量"}
                </Text>
              )}
            </Each>
            <View class="flex-1" />
            <Text class="text-[10px] text-ink-3">
              实际 URL：{buildUrl(current())}
            </Text>
          </View>

          <Scroll class="h-60 border-b border-border px-4 py-2">
            <If when={tab() === "params"}>
              <Each of={current().params} key={(p, i) => `${i}-${p.key}`}>
                {(p, i) => (
                  <View class="flex-row items-center gap-3 py-1.5">
                    <View
                      class="h-4 w-4 items-center justify-center rounded border border-input"
                      onPress={() => updateParam(i(), { enabled: !p().enabled })}
                    >
                      <If when={p().enabled}>
                        <Text class="text-[10px] text-primary">✓</Text>
                      </If>
                    </View>
                    <Input
                      value={p().key}
                      onChange={({ value }) => updateParam(i(), { key: value })}
                      class="w-32 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
                    />
                    <Input
                      value={p().value}
                      onChange={({ value }) => updateParam(i(), { value })}
                      class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
                    />
                    <TextButton
                      label="移除"
                      tone="muted"
                      onPress={() => update({ params: current().params.filter((_, idx) => idx !== i()) })}
                    />
                  </View>
                )}
              </Each>
              <TextButton
                label="＋ 添加参数"
                onPress={() => update({ params: [...current().params, { key: "", value: "", enabled: true }] })}
              />
            </If>

            <If when={tab() === "headers"}>
              <Each of={current().headers} key={(h, i) => `${i}-${h.key}`}>
                {(h, i) => (
                  <View class="flex-row items-center gap-3 py-1.5">
                    <View
                      class="h-4 w-4 items-center justify-center rounded border border-input"
                      onPress={() => updateHeader(i(), { enabled: !h().enabled })}
                    >
                      <If when={h().enabled}>
                        <Text class="text-[10px] text-primary">✓</Text>
                      </If>
                    </View>
                    <Input
                      value={h().key}
                      onChange={({ value }) => updateHeader(i(), { key: value })}
                      class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
                    />
                    <Input
                      value={h().value}
                      onChange={({ value }) => updateHeader(i(), { value })}
                      class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
                    />
                    <TextButton
                      label="移除"
                      tone="muted"
                      onPress={() => update({ headers: current().headers.filter((_, idx) => idx !== i()) })}
                    />
                  </View>
                )}
              </Each>
              <TextButton
                label="＋ 添加请求头"
                onPress={() => update({ headers: [...current().headers, { key: "", value: "", enabled: true }] })}
              />
            </If>

            <If when={tab() === "body"}>
              <Input
                value={current().body}
                onChange={({ value }) => update({ body: value })}
                placeholder='{ "key": "value" }'
                multiline
                class="h-48 w-full rounded-(--radius-card) border border-input bg-card p-3 font-mono text-[11px] text-foreground"
              />
              <Text class="mt-1 text-[10px] text-ink-3">
                GET / HEAD 不发送请求体；其它方法原样发送。
              </Text>
            </If>

            <If when={tab() === "auth"}>
              <View class="gap-2 py-1">
                <View class="flex-row items-center gap-3">
                  <Text class="w-14 text-[11px] text-ink-3">方式</Text>
                  <Each of={["none", "bearer", "basic"]} key={(m) => m}>
                    {(m) => (
                      <Text
                        class="text-[11px]"
                        classList={{
                          "font-semibold text-primary": current().authMode === m(),
                          "text-ink-2": current().authMode !== m(),
                        }}
                        onPress={() => update({ authMode: m() as Request["authMode"] })}
                      >
                        {m() === "none" ? "无" : m() === "bearer" ? "Bearer" : "Basic"}
                      </Text>
                    )}
                  </Each>
                </View>
                <If when={current().authMode === "bearer"}>
                  <View class="flex-row items-center gap-3">
                    <Text class="w-14 text-[11px] text-ink-3">Token</Text>
                    <Input
                      value={current().token}
                      onChange={({ value }) => update({ token: value })}
                      placeholder="{{token}}"
                      class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[11px] text-foreground"
                    />
                  </View>
                </If>
                <If when={current().authMode === "basic"}>
                  <View class="flex-row items-center gap-3">
                    <Text class="w-14 text-[11px] text-ink-3">用户名</Text>
                    <Input
                      value={current().username}
                      onChange={({ value }) => update({ username: value })}
                      class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
                    />
                    <Text class="text-[11px] text-ink-3">密码</Text>
                    <Input
                      value={current().password}
                      onChange={({ value }) => update({ password: value })}
                      masked
                      class="w-40 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
                    />
                  </View>
                </If>
              </View>
            </If>

            <If when={tab() === "script"}>
              <Text class="text-[10.5px] text-ink-3">
                发送前会把 URL、请求头、请求体里的 {"{{变量}}"} 替换为下面的值。
              </Text>
              <Each of={vars()} key={(v, i) => `${i}-${v.key}`}>
                {(v, i) => (
                  <View class="flex-row items-center gap-3 py-1">
                    <Text class="text-[10px] text-ink-3">{"{{"}</Text>
                    <Input
                      value={v().key}
                      onChange={({ value }) =>
                        vars.update((list) => list.map((x, idx) => (idx === i() ? { ...x, key: value } : x)))
                      }
                      class="w-32 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10.5px] text-foreground"
                    />
                    <Text class="text-[10px] text-ink-3">{"}}"}</Text>
                    <Input
                      value={v().value}
                      onChange={({ value }) =>
                        vars.update((list) => list.map((x, idx) => (idx === i() ? { ...x, value } : x)))
                      }
                      class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10.5px] text-foreground"
                    />
                    <TextButton
                      label="移除"
                      tone="muted"
                      onPress={() => vars.update((list) => list.filter((_, idx) => idx !== i()))}
                    />
                  </View>
                )}
              </Each>
              <TextButton
                label="＋ 添加变量"
                onPress={() => {
                  vars.update((list) => [...list, { key: "", value: "", enabled: true }]);
                  save();
                }}
              />
            </If>
          </Scroll>

          <View class="flex-row items-center gap-4 border-b border-border px-4 py-2">
            <Text class="text-[11px] font-semibold text-foreground">响应</Text>
            <Each of={["body", "headers", "time"]} key={(t) => t}>
              {(t) => (
                <Text
                  class="text-[11px]"
                  classList={{ "font-semibold text-primary": responseTab() === t(), "text-ink-2": responseTab() !== t() }}
                  onPress={() => responseTab.set(t())}
                >
                  {t() === "body" ? "Body" : t() === "headers" ? "Headers" : "耗时"}
                </Text>
              )}
            </Each>
            <View class="flex-1" />
            <If when={response()}>
              <Text
                class="text-[11px]"
                classList={{ "text-success": (response()?.status ?? 0) < 400, "text-destructive": (response()?.status ?? 0) >= 400 }}
              >
                {response()!.status} {response()!.statusText} · {response()!.time}ms · {byteLabel(response()!.size)}
              </Text>
              <TextButton label="格式化" tone="muted" onPress={formatResponse} />
            </If>
          </View>

          <Scroll class="flex-1 px-4 py-3">
            <If when={!response()}>
              <EmptyState symbol="⇢" title="还没有响应" hint="填写地址后点「发送」，或按 URL 输入框的回车" />
            </If>
            <If when={response() && responseTab() === "body"}>
              <Text class="font-mono text-[11px] leading-5 text-foreground">{response()!.body}</Text>
            </If>
            <If when={response() && responseTab() === "headers"}>
              <Each of={response()!.headers} key={(h) => h.key}>
                {(h) => (
                  <View class="flex-row gap-3 border-b border-border py-1">
                    <Text class="w-48 font-mono text-[10.5px] text-ink-3">{h().key}</Text>
                    <Text class="flex-1 font-mono text-[10.5px] text-foreground">{h().value}</Text>
                  </View>
                )}
              </Each>
            </If>
            <If when={response() && responseTab() === "time"}>
              <View class="gap-1">
                <Text class="text-[11px] text-foreground">总耗时：{response()!.time} ms</Text>
                <Text class="text-[11px] text-ink-3">响应体：{byteLabel(response()!.size)}</Text>
                <Text class="text-[11px] text-ink-3">请求方式：{current().method}</Text>
                <Text class="text-[11px] text-ink-3">实际 URL：{buildUrl(current())}</Text>
              </View>
            </If>
          </Scroll>

          <StatusBar
            left={`环境 ${envName()} · ${vars().filter((v) => v.enabled).length} 个变量 · 自动保存`}
            right={<Text class="text-[10px] text-primary">{notice()}</Text>}
          />
        </View>
      </View>

      {/* cURL 导入弹层（设计稿 s22）：520 宽，粘贴 + 解析反馈 + 取消 / 导入到集合。 */}
      <If when={importOpen()}>
        <View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
          class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
          onPress={closeImport}
        >
          <View
            testID="curl-import"
            class="w-[520px] gap-3 rounded-[14px] border border-border bg-card p-[22px] shadow-2xl"
            onPress={() => {}}
          >
            <View class="flex-row items-center gap-2">
              <Text class="text-[15px] leading-[22px] font-semibold text-foreground">cURL 导入</Text>
              <View class="flex-1" />
              <Text class="text-[10.5px] text-ink-3">esc 关闭</Text>
            </View>
            <Text class="text-[11px] leading-[16px] text-ink-2">粘贴 cURL 命令，解析后导入到集合。</Text>
            <Input
              testID="curl-input"
              value={curlText()}
              onChange={({ value }) => {
                curlText.set(value);
                curlParsed.set(null);
                curlError.set("");
              }}
              multiline
              placeholder="curl -X POST 'https://api.example.com/v1/orders' -H 'Authorization: Bearer {{token}}'"
              class="h-[120px] rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[11px] text-foreground"
            />
            <View class="flex-row items-center gap-2">
              <TextButton label="解析" tone="muted" onPress={parseCurl} />
              <If when={Boolean(curlParsed())}>
                <Text class="text-[10.5px] text-success">
                  {`解析成功：${curlParsed()?.method ?? ""} ${curlParsed()?.path ?? ""} · ${
                    curlParsed()?.headers.length ?? 0
                  } 个请求头 · ${curlParsed()?.variables.length ?? 0} 个变量`}
                </Text>
              </If>
              <If when={Boolean(curlError())}>
                <Text class="text-[10.5px] text-destructive" style={{ numberOfLines: 2 }}>
                  {`解析失败：${curlError()}`}
                </Text>
              </If>
            </View>
            <If when={Boolean(curlParsed())}>
              <View class="gap-1 rounded-(--radius-control) bg-muted px-3 py-2">
                <View class="flex-row gap-2">
                  <Text class="w-12 text-[10px] text-ink-3">方法</Text>
                  <Text class="text-[11px] font-semibold text-foreground">{curlParsed()?.method ?? ""}</Text>
                </View>
                <View class="flex-row gap-2">
                  <Text class="w-12 text-[10px] text-ink-3">URL</Text>
                  <Text class="flex-1 text-[11px] text-ink-2" style={{ numberOfLines: 1 }}>
                    {curlParsed()?.url ?? ""}
                  </Text>
                </View>
                <View class="flex-row gap-2">
                  <Text class="w-12 text-[10px] text-ink-3">Headers</Text>
                  <Text class="flex-1 text-[11px] text-ink-2">{`${curlParsed()?.headers.length ?? 0} 条`}</Text>
                </View>
                <If when={(curlParsed()?.variables.length ?? 0) > 0}>
                  <View class="flex-row gap-2">
                    <Text class="w-12 text-[10px] text-ink-3">变量</Text>
                    <Text class="flex-1 font-mono text-[10.5px] text-primary">
                      {(curlParsed()?.variables ?? []).map((name) => `{{${name}}}`).join(" ")}
                    </Text>
                  </View>
                </If>
              </View>
            </If>
            <View class="flex-row justify-end gap-2.5 border-t border-border pt-3">
              <View class="rounded-[6px] border border-input bg-card px-3 py-[5px]" onPress={closeImport}>
                <Text class="text-[12px] leading-[17px] text-foreground">取消</Text>
              </View>
              <View
                class="rounded-[6px] px-3 py-[5px]"
                classList={{ "bg-primary": Boolean(curlParsed()), "bg-muted": !curlParsed() }}
                onPress={importCurl}
              >
                <Text
                  class="text-[12px] leading-[17px] font-semibold"
                  classList={{ "text-primary-foreground": Boolean(curlParsed()), "text-ink-3": !curlParsed() }}
                >
                  导入到集合
                </Text>
              </View>
            </View>
          </View>
        </View>
      </If>
    </View>
  );
}
