// API 调试器的数据模型：键值对、请求、响应与默认集合。
export type KV = { key: string; value: string; enabled: boolean };

export type Request = {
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

export type Response = {
  status: number;
  statusText: string;
  time: number;
  size: number;
  headers: KV[];
  body: string;
};

/** 方法轮换顺序（点方法徽章切换）。 */
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];
/** 工作区存储键。 */
export const KEY = "qingqi.api.workspace.v2";

/** 默认集合：两个分组、五个接口，新用户打开就有一份能发的示例。 */
export const DEFAULT_REQUESTS: Request[] = [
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

/** 新建接口的空白模板。 */
export function emptyRequest(id: string): Request {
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

/** 把 `{{name}}` 换成环境变量里的值（未命中保持原样）。 */
export function interpolate(value: string, vars: KV[]): string {
  return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (whole, name: string) => {
    const found = vars.find((v) => v.enabled && v.key === name);
    return found ? found.value : whole;
  });
}

/** 实际发送的 URL：替换变量后拼上启用的查询参数。 */
export function buildUrl(r: Request, vars: KV[]): string {
  const raw = interpolate(r.url, vars);
  const query = r.params
    .filter((p) => p.enabled && p.key)
    .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(interpolate(p.value, vars))}`)
    .join("&");
  if (!query) return raw;
  return `${raw}${raw.includes("?") ? "&" : "?"}${query}`;
}
