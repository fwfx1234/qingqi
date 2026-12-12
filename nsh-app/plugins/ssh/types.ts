// 远程管理的数据模型：连接、默认连接、新建连接表单与 SFTP 文件项。
// 这里只有纯类型 / 常量，不碰 signal 与 IO，模型与面板都可以直接引用。
export interface Connection {
  id: string;
  name: string;
  host: string;
  user: string;
  port: number;
  auth: "key" | "password";
  keyPath: string;
  state: "idle" | "connecting" | "connected" | "failed";
  error?: string;
}

/** 默认连接：新用户打开就有一组能点的示例会话。 */
export const DEFAULTS: Connection[] = [
  { id: "prod", name: "生产环境", host: "prod.shop.com", user: "deploy", port: 22, auth: "key", keyPath: "~/.ssh/id_ed25519", state: "idle" },
  { id: "staging", name: "预发布", host: "staging.shop.com", user: "deploy", port: 22, auth: "key", keyPath: "~/.ssh/id_ed25519", state: "idle" },
  { id: "db", name: "跳板机", host: "10.0.8.12", user: "ops", port: 2222, auth: "password", keyPath: "", state: "idle" },
];

/** 新建连接弹层的表单值；端口保持字符串，提交时再转数字。 */
export interface ConnectionForm {
  name: string;
  host: string;
  port: string;
  user: string;
  auth: "key" | "password";
  keyPath: string;
}

/** 表单初值：与旧实现一致，默认密钥认证并预填常用私钥路径。 */
export const EMPTY_FORM: ConnectionForm = {
  name: "",
  host: "",
  port: "22",
  user: "",
  auth: "key",
  keyPath: "~/.ssh/id_ed25519",
};

/** SFTP 列表的一行；mode / size 直接取 `ls -la` 的列。 */
export interface RemoteFile {
  name: string;
  size: string;
  mode: string;
}
