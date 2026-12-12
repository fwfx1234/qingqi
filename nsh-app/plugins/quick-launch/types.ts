// 快速启动的数据模型：动作、运行记录、默认数据与纯格式化。
//
// 这里不碰 signal / Storage / 进程，视图与 use-* 都可以安全引用，也方便单测。

/** 动作类型：决定是起本地进程还是交给宿主打开 URL。 */
export type Kind = "shell" | "python" | "node" | "url";

export interface Action {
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

export interface RunRecord {
  id: string;
  actionId: string;
  actionName: string;
  at: number;
  /** 耗时（毫秒）。 */
  duration: number;
  code: number | null;
}

export const ACTIONS_KEY = "quick.actions";
export const HISTORY_KEY = "quick.history";
/** 历史保留条数（设计稿「最近 8 条」）。 */
export const HISTORY_LIMIT = 8;

/** 默认动作：新用户打开就能看到一份可运行、可搜索的示例。 */
export const DEFAULT_ACTIONS: Action[] = [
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
