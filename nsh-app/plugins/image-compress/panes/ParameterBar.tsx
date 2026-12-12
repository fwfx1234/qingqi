// 顶部参数条：格式 / 质量 / 尺寸 / alpha / 自动保存 / 输出目录 / 开始压缩。
//
// 只读模型并转发事件；参数变更后的持久化由 `settings.persist()` 负责。
import { Text, View } from "nsh";
import { Btn, BtnText, Field, Switch } from "../../../src/ui/kit";
import type { ImageCompressModel } from "../model";
import { FORMAT_OPTIONS } from "../types";

/** 参数条。 */
export function ParameterBar(props: { model: ImageCompressModel }) {
  const { settings, queue, qingqi } = props.model;

  return (
    <View class="h-[46px] shrink-0 flex-row items-center gap-3.5 border-b border-border px-3.5">
      <View class="shrink-0 flex-row items-center gap-[2px] rounded-[6px] bg-secondary p-[2px]">
        <Each of={FORMAT_OPTIONS} key={(option) => option.value}>
          {(option) => (
            <View
              class="shrink-0 rounded-[4px] px-2.5 py-1"
              classList={{ "bg-card shadow-sm": settings.format() === option().value }}
              onPress={() => {
                settings.format.set(option().value);
                settings.persist();
              }}
            >
              <Text
                class="text-[11px] leading-[16px]"
                classList={{
                  "text-foreground": settings.format() === option().value,
                  "text-ink-2": settings.format() !== option().value,
                }}
              >
                {option().label}
              </Text>
            </View>
          )}
        </Each>
      </View>

      <View class="shrink-0 flex-row items-center gap-1.5">
        <Text class="text-[11px] leading-[16px] text-ink-2">质量</Text>
        <Field
          value={String(settings.quality())}
          onChange={(value) => {
            const next = Number(value.replace(/[^\d]/g, ""));
            if (next >= 1 && next <= 100) {
              settings.quality.set(next);
              settings.persist();
            }
          }}
          class="w-11 text-center"
          testID="image-quality"
        />
      </View>

      <View class="shrink-0 flex-row items-center gap-1.5">
        <Text class="text-[11px] leading-[16px] text-ink-2">尺寸</Text>
        <Field
          value={String(settings.dimension())}
          onChange={(value) => {
            const next = Number(value.replace(/[^\d]/g, ""));
            settings.dimension.set(Number.isFinite(next) ? next : 0);
          }}
          class="w-14 text-center"
          testID="image-dimension"
        />
      </View>

      <View class="shrink-0 flex-row items-center gap-1.5">
        <Switch
          checked={settings.alpha()}
          label="保留 alpha"
          onChange={(next) => {
            settings.alpha.set(next);
            settings.persist();
          }}
        />
        <Text class="text-[11px] leading-[16px] text-ink-2">保留 alpha</Text>
      </View>

      <BtnText
        label={settings.autoSave() ? "自动保存 ✓" : "仅压缩"}
        tone="muted"
        onPress={() => settings.autoSave.set(!settings.autoSave())}
        testID="image-autosave"
      />

      <BtnText label="输出目录" tone="muted" onPress={() => void qingqi?.app.openExternal(settings.dir())} />
      <View class="flex-1" />
      <Btn
        label={queue.busy() ? "压缩中…" : "开始压缩"}
        tone="primary"
        disabled={queue.busy()}
        onPress={() => void queue.compressAll()}
        testID="image-compress"
      />
    </View>
  );
}
