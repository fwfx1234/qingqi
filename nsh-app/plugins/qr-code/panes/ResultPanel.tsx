// 右栏：生成态 / 识别态共用的结果预览与动作。
//
// 预览矩阵来自 Rust，绘制纯函数在 canvas.ts；复制 / 打开 / 另存都转发给模型。
import { Canvas, Text, View } from "nsh";
import { hintOf } from "../../../src/ui/keys";
import { Btn, Pill } from "../../../src/ui/kit";
import { drawMatrix } from "../canvas";
import type { QrModel } from "../model";
import { clockOf, kindOf } from "../format";
import { PREVIEW } from "../types";

/** 结果与动作面板。 */
export function ResultPanel(props: { model: QrModel }) {
  const { qr } = props.model;

  return (
    <View class="flex-1 flex-col px-4 py-3.5">
      <View class="flex-row items-center">
        <Pill text={qr.scanned() ? "识别结果" : "结果"} tone="acc" />
        <View class="flex-1" />
        <Text class="text-[11px] leading-[16px] text-ink-3">生成态 / 识别态共用</Text>
      </View>

      <If when={qr.matrix()}>
        {(value) => (
          <View class="mt-3.5 items-center">
            <View class="rounded-[6px] border border-border bg-card p-1.5">
              <Canvas
                style={{ width: PREVIEW, height: PREVIEW }}
                // 在 draw 内读 border，与重构前一样让画布随静区变化重绘。
                draw={(cx) => drawMatrix(value().rows, qr.border())(cx)}
              />
            </View>
          </View>
        )}
      </If>
      <If when={!qr.matrix()}>
        <View class="mt-3.5 items-center">
          <View class="h-[180px] w-[180px] items-center justify-center rounded-[6px] border border-border bg-muted">
            <Text class="text-[11px] leading-[16px] text-ink-3">
              {qr.busy() ? "处理中…" : qr.scanned() ? "已识别" : "输入内容后生成"}
            </Text>
          </View>
        </View>
      </If>

      <Text class="mt-3 text-center font-mono text-[12px] leading-[17px] text-ink-2" style={{ numberOfLines: 3 }}>
        {qr.shown() || "—"}
      </Text>
      <Text class="mt-1.5 text-center text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
        {qr.scanned()
          ? `识别于 ${clockOf(Date.now())} · ${kindOf(qr.scanned())}`
          : qr.matrix()
            ? `生成于 ${clockOf(qr.savedAt())} · ${qr.size()} × ${qr.size()} px · ${kindOf(qr.content())}`
            : "尚未生成"}
      </Text>

      <View class="mt-3 flex-row items-center justify-center gap-2">
        <Btn label={`${hintOf("mod+c")} 复制`} tone="primary" compact onPress={() => void qr.copyContent()} testID="qr-copy" />
        <Btn label={`${hintOf("mod+o")} 打开链接`} compact onPress={() => void qr.openLink()} testID="qr-open" />
        <Btn label={`${hintOf("mod+s")} 另存图片`} compact onPress={() => void qr.savePng()} testID="qr-save" />
      </View>

      <View class="flex-1" />
      <Text class="text-[11px] leading-[16px] text-ink-3">{qr.notice()}</Text>
    </View>
  );
}
