// 内置插件：剪贴板核心（常驻监听 + 列表/预览双栏窗口）。
// 数据来自 SQLite（core/clipboard），图片落盘；置顶、删除、清空都作用于真实记录。
// 布局对齐设计稿 08：顶部筛选行 + 搜索框，主体左列表 34% + 右预览 66%，底部状态栏。
// 键盘：↑↓ 选行、←→ 切分类（在 ./clipboard/model 里绑定）。
import { Text, View } from "nsh";
import { definePlugin } from "../sdk";
import type { PluginContext } from "../sdk";
import {
  historyCount,
  startClipboardWatcher,
  stopClipboardWatcher,
} from "../core/clipboard";
import { StatusBar } from "../ui/Controls";
import { ConfirmDialog } from "../ui/states";
import { FilterBar } from "./clipboard/FilterBar";
import { HistoryList } from "./clipboard/HistoryList";
import { PreviewPane } from "./clipboard/PreviewPane";
import { SettingsPanel } from "./clipboard/SettingsPanel";
import { filterLabel, useClipboard } from "./clipboard/model";

export function ClipboardView(props: { ctx?: PluginContext }) {
  const model = useClipboard(props.ctx);

  return (
    <View class="flex-1 flex-col">
      <FilterBar model={model} />

      <View class="flex-1 flex-row overflow-hidden">
        <HistoryList model={model} />
        <PreviewPane model={model} />
      </View>

      <If when={model.settingsOpen()}>
        <SettingsPanel model={model} />
      </If>

      <StatusBar
        left={`已加载 ${model.visible().length} 条${model.hasMore() ? " · 继续滚动加载更多" : " · 已全部加载"}  ·  当前：${filterLabel(model)}`}
        right={<Text class="text-[10px] text-ink-3">{model.notice() || "双击 / ↵ 复制并关闭  ·  采集 文本 / 图片 / 文件  ·  Alt+V"}</Text>}
      />

      <ConfirmDialog
        open={model.confirmClear()}
        title="清空剪贴板历史？"
        body={`未置顶的 ${historyCount("all") - historyCount("pinned")} 条会被删除，置顶的 ${historyCount("pinned")} 条保留，此操作不可撤销。`}
        confirmLabel="清空"
        danger
        onConfirm={model.clear}
        onCancel={() => model.confirmClear.set(false)}
      />
    </View>
  );
}

export default definePlugin({
  id: "com.qingqi.clipboard",
  manifest: {
    name: "剪贴板",
    description: "搜索、固定与批量清理文本 / 图片 / 链接",
    icon: "clipboard",
    keywords: ["剪贴板", "历史", "clipboard", "粘贴"],
    prefixes: ["cb"],
    type: "jsx",
    form: "window",
    // 对齐旧版剪贴板插件 manifest.background = true：
    // 采监听在宿主启动时开启，关掉窗口 / 隐藏启动器都不影响。
    background: true,
    // 全局入口：像启动器一样浮在全屏 App 之上，随时唤起。
    window: {
      width: 1100,
      height: 720,
      minWidth: 820,
      minHeight: 540,
      multiple: false,
      level: "aboveDock",
      overFullscreen: true,
      idleTimeoutSecs: 300,
    },
    restore: "windows",
  },
  contributes: {
    features: [
      {
        id: "open",
        title: "剪贴板历史",
        description: "搜索、置顶与回写剪贴板",
        keywords: ["剪贴板", "历史", "粘贴"],
        cmds: ["cb", "剪贴板", "clipboard"],
        recommendMatchers: [{ kind: "text", weight: 0.3 }],
      },
    ],
  },
  startBackground() {
    startClipboardWatcher();
  },
  stopBackground() {
    stopClipboardWatcher();
  },
  render(ctx) {
    return <ClipboardView ctx={ctx} />;
  },
});
