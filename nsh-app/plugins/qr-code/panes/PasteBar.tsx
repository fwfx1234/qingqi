// 顶部粘贴条：粘贴按钮 + 自动判断输入 + 本机处理说明。
//
// 输入框和粘贴按钮都只是把事件转发给模型，自动判断在 use-qr 的 paste 里。
import { Text, View } from "nsh";
import { hintOf } from "../../../src/ui/keys";
import { Field, Pill } from "../../../src/ui/kit";
import type { QrModel } from "../model";

/** 粘贴条。 */
export function PasteBar(props: { model: QrModel }) {
  const { qr } = props.model;

  return (
    <View class="shrink-0 flex-row items-center gap-2.5 border-b border-border px-3.5 py-2.5">
      <Pill text={`${hintOf("mod+v")} 粘贴`} tone="acc" onPress={() => void qr.paste()} />
      <Field
        flex
        value={qr.content()}
        onChange={(value) => qr.content.set(value)}
        placeholder="粘贴文字 → 生成 · 粘贴/拖入图片 → 识别（自动判断）"
        onSubmit={() => void qr.generate()}
        testID="qr-input"
      />
      <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">本机处理 · 不上传</Text>
    </View>
  );
}
