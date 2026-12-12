# 前端（TSX）代码组织约定

> 适用于 `nsh-app/` 下的宿主与插件 TSX。目标是：**一个文件只承担一个职责**，
> 状态与视图分离，模型按关注点拆分，而不是把所有逻辑塞进一个 `view.tsx` 或一个 `model.ts`。

## 1. 分层

每个有状态的界面（插件 / 内置页 / 宿主窗口）按下面的层次组织：

```
<feature>/
  index.tsx       入口 / definePlugin / 生命周期（插件才有）
  view.tsx        组合层：只搭布局、连模型，不写业务流程
  model.ts        门面：组合 2~4 个关注点；单领域可省略
  use-<domain>.ts 一个关注点一个模型（工作区 / 发送 / 导入 / 同步 / 规则…）
  panes/          展示组件：一个面板一个文件，只读模型或 props
    <Name>Pane.tsx
  format.ts       纯函数：格式化、分类、时间 / 字节换算，不碰 signal / IO
  types.ts        纯类型 / 常量 / 默认数据
```

插件的 `index.tsx` / `package.tsx` / `manifest.*` / `nsh.json` 留在根目录（打包器与清单约定），
其余文件按角色分：模型在根、面板在 `panes/`。这样根目录一眼能看出「入口 / 状态 / 数据」，
不会和十几个 UI 组件混在一起。

- **view.tsx**：理想 30~80 行。出现第二个 `signal`、`fetch`、`Storage` 或 `effect` 就说明该下沉。
- **model.ts**：只做组合与跨子模型的动作（例如切接口时清空响应），不实现具体领域逻辑；
  只有一个领域（如 JSON 解析）时可以由 `use-<domain>.ts` 直接充当，不强行加一层空门面。
- **use-\*.ts**：一个文件一个领域，目标 ≤180 行；超过就继续按关注点拆。
- **panes/**：一个面板一个文件，目标 ≤150 行；只负责画和转发事件。
  只被两个面板共享的小件（如 `KindPill`）可以留在 `panes/` 内，不单独提到根目录。
- **format.ts / types.ts**：无副作用、可单测；视图与模型都可引用。

## 2. model 要不要提取

不是所有状态都值得建 model。满足下面**任意两条**再提取：

1. 有异步 / IO / 持久化（`Storage`、`fetch`、Rust 引擎、文件系统）；
2. 状态被两个以上子组件读取，或需要跨面板共享；
3. 有派生计算（过滤、分组、统计、可用性判断）；
4. 有 3 个以上互相关联的 signal；
5. 同一段逻辑未来会被第二个入口复用。

反例（不要提取）：

- 单个 `signal<boolean>` 控制本地弹层，且只有本组件读写 → 留在组件里；
- `formatBytes` / 颜色映射 / 时间格式化 → 放 `format.ts`，不要塞进 model；
- 纯展示的 hover / focus 样式 → 留在 Pane 内。

提取后必须**按关注点继续拆**。一个 300 行的 `model.ts` 仍然是职责糅合：例如 API 调试器拆成
`use-workspace`（集合 / 环境变量 / 持久化）、`use-sender`（发送 / 响应）、`use-curl-import`
（解析 / 导入），`model.ts` 只组合并处理「切接口要清响应」这类跨域动作；HTTP 抓包同理拆成
`use-capture-proxy` / `use-capture-entries` / `use-capture-rules` / `use-capture-replay`，
由 `model.ts` 负责轮询编排。

## 3. 响应式规则（nsh signals）

- 组件体只执行一次；**在 JSX 表达式里读 signal**，不要在组件体里先求值成普通变量再传下去。
- 子组件需要随数据更新时，传 **模型对象或访问器函数**（`() => items()` / `current()`），
  在子组件的 JSX 里调用；不要把数组快照作为 prop 传给自定义组件。
- `Each` 的 `key` 回调收到的是**普通值**（不是访问器），返回稳定字符串；不要用随机数。
- `effect` 只在模型 / 组件体内调用一次，返回清理函数；定时器、订阅必须清理。
- 派生值优先用 `computed`；只在需要惰性调用时用普通函数。
- 事件处理函数可以内联（组件体只执行一次，不存在 React 的重复创建问题），
  但复杂流程应放回 model。

### 与 React Hooks 的差异

这套 TSX 跑在 nsh 上，组件函数只执行一次，没有依赖数组与重渲染，因此：

- 不引入 `useMemo` / `useCallback` / `useEffect`；跨渲染缓存用 `computed` / `persistent`，
  副作用用 `effect`（自带清理）；
- `useXxx` 不是 React Hook，而是「渲染期调用一次的状态工厂」，由它创建 signal 并返回动作；
  仍要求无条件、按固定顺序调用，避免条件分支导致 signal 作用域错位；
- 判断「要不要提取 model」看的是状态复杂度与复用面，而不是「有没有 Hook 依赖」。
- 单一领域的状态机（如启动器）可以保留一个较大的 `use-launcher`，但要把纯数据 / 行模型
  （`items.ts`）与跨模块注册表（`registry.ts`）拆出去，避免状态机同时承担常量与宿主桥接。


## 4. 命名与导出

- 模型统一 `use<Feature>` / `use<Domain>`，返回对象（signal、派生值、动作），
  并导出 `export type XxxModel = ReturnType<typeof useXxx>`。
- 面板组件用 `<XxxPane>` / `<XxxBar>` / `<XxxDialog>` / `<XxxTable>`，一个文件一个。
- 纯函数用动词开头：`buildUrl` / `formatBytes` / `matchesKind`。
- 入口导出（`render`、`view` 的组件名、`index.tsx` 默认导出）保持不变，避免破坏 registry / 打包。

## 5. 交互与可观测性

- 重构不得改变用户可见文案、testID、按钮顺序与快捷键；`tests/` 依赖这些选择器。
- 异步动作必须有进行中 / 成功 / 失败反馈，失败文案要说明原因。
- 列表空态、加载态、错误态使用 `src/ui/States.tsx` / `Controls.tsx` 的共享组件，不各写一套。

## 6. 提交前检查

```bash
cd nsh-app && nsh check          # 类型 + Rust
cd nsh-app && nsh test --target macos   # 端到端（真机或 headless）
```

自查清单：

- [ ] `view.tsx` 只做组合，没有业务流程；
- [ ] 每个 `use-*.ts` 只负责一个领域；
- [ ] 没有把 signal 快照当 prop 传给自定义组件；
- [ ] 定时器 / 订阅 / 事件监听有清理；
- [ ] 用户可见文案与 testID 未变；
- [ ] 新增的纯函数在 `format.ts` / `types.ts`，没有副作用。
