// 二维码：单一界面。上半区输入内容（内核实时生成二维码），同一界面也能识别图片；
// 下半区一条历史记录，点击即回填。内联形态沿用启动器顶栏输入，不重复画输入框。
import { Canvas, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { PluginContext } from "../../src/sdk";
import { Btn } from "../../src/ui/kit";
import { drawMatrix } from "./canvas";
import { kindOf } from "./format";
import { BORDER, PREVIEW } from "./types";
import { useQr } from "./use-qr";

/** 单界面二维码视图。 */
export function QrCode(props: { ctx?: PluginContext }) {
  const qr = useQr(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row gap-6 px-6 py-4">
        {/* 左：输入与识别，共用同一份内容。 */}
        <View class="flex-1 flex-col gap-3">
          <Text class="text-[11px] leading-[16px] text-ink-2">内容（输入即实时生成二维码）</Text>
          <If when={!qr.inline}>
            <Input
              testID="qr-content"
              value={qr.content()}
              onChange={({ value }) => qr.setContent(value)}
              multiline
              autoFocus
              placeholder="输入文字，或从剪贴板自动粘贴图片识别"
              class="h-[110px] shrink-0 rounded-[6px] border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-[17px] text-foreground"
            />
          </If>
          <If when={qr.inline}>
            <View class="h-[110px] shrink-0 rounded-[6px] border border-input bg-card px-2.5 py-2">
              <Text class="text-[11px] leading-[16px] text-ink-3">在启动器输入框输入，二维码会实时生成</Text>
            </View>
          </If>

          <View class="flex-row items-center gap-2">
            <Btn testID="qr-paste" label="识别剪贴板图片" compact onPress={() => void qr.pasteClipboard()} />
            <Btn testID="qr-copy" label="复制文本" compact onPress={() => void qr.copyContent()} />
            <Btn testID="qr-save" label="另存 PNG" compact onPress={() => void qr.savePng()} />
          </View>

          <Text class="min-h-[16px] text-[11px] leading-[16px] text-ink-3">{qr.notice()}</Text>
          <If when={qr.scanned()}>
            <View class="gap-1 rounded-[6px] border border-border bg-card p-2.5">
              <Text class="text-[10px] text-primary">识别结果</Text>
              <Text class="font-mono text-[12px] leading-[17px] text-foreground" style={{ numberOfLines: 4 }}>
                {qr.scanned()}
              </Text>
            </View>
          </If>
        </View>

        {/* 右：二维码预览。 */}
        <View class="w-[300px] shrink-0 items-center justify-center rounded-[8px] border border-border bg-card p-3">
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
                {qr.busy() ? "生成中…" : "输入文字或粘贴二维码图片"}
              </Text>
            </View>
          </If>
          <Text class="mt-2 text-[10.5px] text-ink-3">{kindOf(qr.content())}</Text>
        </View>
      </View>

      {/* 记录：一条横向可点列表，点击回填、右侧删除。 */}
      <View class="shrink-0 border-t border-border px-6 py-2">
        <View class="mb-1.5 flex-row items-center gap-2">
          <Text class="text-[11px] font-semibold text-ink-2">记录</Text>
          <Text class="text-[10px] text-ink-3">{`${qr.history().length} 条 · 点击回填`}</Text>
        </View>
        <If when={qr.history().length === 0}>
          <Text class="py-1 text-[10.5px] text-ink-3">生成或识别过的内容会出现在这里</Text>
        </If>
        <If when={qr.history().length > 0}>
          <Scroll class="max-h-[120px]">
            <Each of={qr.history()} key={(item, i) => `${item.at}-${i}`}>
              {(item, i) => (
                <View class="mb-1 flex-row items-center gap-2 rounded-(--radius-control) bg-secondary/60 px-2 py-1">
                  <View class="flex-1" onPress={() => qr.restore(item())}>
                    <Text class="text-[10.5px] text-foreground" style={{ numberOfLines: 1 }}>
                      {`${item().from === "scan" ? "识别" : "生成"} · ${item().text}`}
                    </Text>
                  </View>
                  <Text class="text-[10px] text-ink-3" onPress={() => qr.forget(i())}>
                    删除
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </If>
      </View>

      <View class="shrink-0 flex-row items-center gap-3 border-t border-border px-5 py-1.5">
        <Text class="text-[11px] leading-[16px] text-ink-3">本机处理 · 不上传</Text>
        <View class="flex-1" />
      </View>
    </View>
  );
}
