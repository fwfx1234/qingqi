// 二维码（简化版）：左边一段文字 / 窄输入框 + 两个动作，右边实时预览。
//
// 内联形态不重复画输入框：启动器顶栏就是输入框，内容通过 `inline.onInput` 实时同步。
// 窗口形态保留一个输入框，打开即可输入；两种形态都是「边打边生成」。
import { Canvas, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { PluginContext } from "../../src/sdk";
import { Btn } from "../../src/ui/kit";
import { drawMatrix } from "./canvas";
import { kindOf } from "./format";
import { BORDER, PREVIEW } from "./types";
import { useQr } from "./use-qr";

export function QrCode(props: { ctx?: PluginContext }) {
  const qr = useQr(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row items-center justify-center gap-8 px-8 py-5">
        <View class="w-[300px] flex-col gap-3">
          <If when={!qr.inline}>
            <Text class="text-[11px] leading-[16px] text-ink-2">内容</Text>
            <Input
              testID="qr-content"
              value={qr.content()}
              onChange={({ value }) => qr.setContent(value)}
              multiline
              autoFocus
              placeholder="输入文字，二维码实时生成"
              class="h-[86px] shrink-0 rounded-[6px] border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-[17px] text-foreground"
            />
          </If>
          <If when={qr.inline}>
            <Text class="text-[11px] leading-[16px] text-ink-3">在启动器输入框输入，二维码会实时生成</Text>
          </If>
          <Text class="font-mono text-[12px] leading-[18px] text-foreground" style={{ numberOfLines: 4 }}>
            {qr.content() || "—"}
          </Text>
          <View class="flex-row items-center gap-2">
            <Btn testID="qr-copy" label="复制文本" compact onPress={() => void qr.copyContent()} />
            <Btn testID="qr-save" label="另存 PNG" compact onPress={() => void qr.savePng()} />
          </View>
          <Text class="min-h-[16px] text-[11px] leading-[16px] text-ink-3">{qr.notice()}</Text>
        </View>

        <View class="items-center justify-center rounded-[8px] border border-border bg-card p-3">
          <If when={qr.matrix()}>
            {(value) => (
              <Canvas
                style={{ width: PREVIEW, height: PREVIEW }}
                draw={(cx) => drawMatrix(value().rows, BORDER)(cx)}
              />
            )}
          </If>
          <If when={!qr.matrix()}>
            <View class="h-[220px] w-[220px] items-center justify-center rounded-[6px] bg-muted">
              <Text class="text-[11px] leading-[16px] text-ink-3">
                {qr.busy() ? "生成中…" : "输入文字后自动生成"}
              </Text>
            </View>
          </If>
        </View>
      </View>

      <View class="shrink-0 flex-row items-center gap-3 border-t border-border px-5 py-2">
        <Text class="text-[11px] leading-[16px] text-ink-3">本机处理 · 不上传</Text>
        <View class="flex-1" />
        <Text class="text-[11px] leading-[16px] text-ink-3">{kindOf(qr.content())}</Text>
      </View>
    </View>
  );
}
