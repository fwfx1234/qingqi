// 左栏：内容 / 图片输入与生成参数。
//
// 输入框、拖入提示、纠错等级、尺寸、边距与「生成 / 重新识别」都转发给模型；
// 参数改动后若已有矩阵则立即重算，保持重构前的即时预览。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { QrErrorCorrection } from "../../../src/sdk";
import { hintOf } from "../../../src/ui/keys";
import { Btn, BtnText, Field, FormRow, SecLabel, Segmented } from "../../../src/ui/kit";
import type { QrModel } from "../model";

/** 内容与生成参数面板。 */
export function GeneratePanel(props: { model: QrModel }) {
  const { qr, tab } = props.model;

  return (
    <View class="w-1/2 flex-col border-r border-border px-4 py-3.5">
      <SecLabel text="内容 / 图片" />
      <Input
        value={qr.content()}
        onChange={(e: { value: string }) => qr.content.set(e.value)}
        onKeyDown={(e: { key: string; modifiers: { platform: boolean } }) => {
          if (e.key === "Enter" && e.modifiers.platform) void qr.generate();
        }}
        multiline
        placeholder="输入文本，或把截图拖进来直接识别"
        class="mt-2 h-[70px] shrink-0 rounded-[6px] border border-input bg-card px-2.5 py-2 font-mono text-[12px] leading-[17px] text-foreground"
        testID="qr-content"
      />
      <Text class="mt-1.5 text-[11px] leading-[16px] text-ink-3">拖入截图到此处也可直接解码</Text>

      <View class="my-3.5 h-px shrink-0 bg-border" />

      <SecLabel text="生成参数" />
      <View class="mt-2 gap-2">
        <FormRow label="纠错等级" w={72}>
          <Segmented
            value={qr.ec()}
            options={[
              { value: "M" as QrErrorCorrection, label: "M" },
              { value: "Q" as QrErrorCorrection, label: "Q" },
              { value: "H" as QrErrorCorrection, label: "H" },
            ]}
            onChange={(value) => {
              qr.ec.set(value);
              if (qr.matrix()) void qr.generate();
            }}
          />
        </FormRow>
        <FormRow label="尺寸" w={72}>
          <Field
            value={String(qr.size())}
            onChange={(value) => {
              const next = Number(value.replace(/[^\d]/g, ""));
              if (next >= 64 && next <= 2048) qr.size.set(next);
            }}
            class="w-[100px] text-center"
            testID="qr-size"
          />
          <Text class="text-[11px] leading-[16px] text-ink-3">px</Text>
        </FormRow>
        <FormRow label="边距" w={72}>
          <Field
            value={String(qr.border())}
            onChange={(value) => {
              const next = Number(value.replace(/[^\d]/g, ""));
              qr.border.set(Number.isFinite(next) ? Math.min(32, next) : 4);
            }}
            class="w-[100px] text-center"
            testID="qr-border"
          />
          <Text class="text-[11px] leading-[16px] text-ink-3">模块</Text>
        </FormRow>
      </View>

      <BtnText
        label={`${hintOf("mod+enter")} 生成 / 重新识别`}
        onPress={() => (tab() === "scan" ? void qr.recognize() : void qr.generate())}
        testID="qr-generate"
      />

      <View class="flex-1" />
      <If when={tab() === "scan"}>
        <View class="flex-row items-center gap-2">
          <Btn label="选择图片识别" compact onPress={() => void qr.recognize()} testID="qr-pick" />
          <BtnText
            label="清空"
            tone="muted"
            onPress={() => {
              qr.content.set("");
              qr.matrix.set(null);
              qr.scanned.set("");
              qr.notice.set("已清空");
            }}
          />
        </View>
      </If>
    </View>
  );
}
