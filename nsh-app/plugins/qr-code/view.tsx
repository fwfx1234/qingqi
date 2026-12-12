// 二维码（设计稿 s12）：粘贴条 + 生成/识别/历史三个 Tab + 左右双栏 + 26 状态栏。
//
// 生成与识别是同一个工作区：粘贴条自动判断输入是文本（生成）还是图片（识别），
// Tab 只是「判断失败时的手动兜底」。编码、PNG 落盘、图片解码全部在 Rust。
//
// 状态机在 ./model（历史 / 生成识别两个子模型），视图按「粘贴条 / 页签 / 左栏 /
// 右栏 / 历史覆盖层」拆开；本文件只负责组合。
import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { PluginContext } from "../../src/sdk";
import { StatusBar } from "../../src/ui/kit";
import { hintOf } from "../../src/ui/keys";
import { useQrCode } from "./model";
import { PasteBar } from "./panes/PasteBar";
import { QrTabs } from "./panes/QrTabs";
import { GeneratePanel } from "./panes/GeneratePanel";
import { ResultPanel } from "./panes/ResultPanel";
import { HistoryPanel } from "./panes/HistoryPanel";
import { HISTORY_KEY, HISTORY_LIMIT } from "./types";

export function QrCode(props: { ctx?: PluginContext }): JSX.Element {
  const model = useQrCode(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background" onKeyDown={model.onKey}>
      <PasteBar model={model} />
      <QrTabs model={model} />

      <View class="flex-1 flex-row">
        <GeneratePanel model={model} />
        <ResultPanel model={model} />
      </View>

      <HistoryPanel model={model} />

      <StatusBar
        left={`本机处理 · 不联网 · 历史 ≤${HISTORY_LIMIT}（共用 ${HISTORY_KEY}）`}
        right={
          <View class="flex-row items-center gap-1.5">
            <Text class="text-[11px] leading-[16px] text-ink-3">{`${hintOf("mod+v")} 粘贴 · ${hintOf("mod+shift+c")} 复制`}</Text>
          </View>
        }
      />
    </View>
  );
}
