// 剪贴板设置浮层：采集范围、文本上限、过滤规则、打开快捷键、清空入口。
import { Text, View } from "nsh";
import { historyCount } from "../../core/clipboard";
import { Segmented, SettingRow, TextButton, Toggle } from "../../ui/Controls";
import { control } from "../../ui/theme";
import { formatShortcut, patchPrefs, prefs } from "../../core/prefs";
import type { ClipboardModel } from "./model";

/** 设置浮层（标题栏「设置」展开）。 */
export function SettingsPanel(props: { model: ClipboardModel }) {
  const model = props.model;
  return (
    <View class="absolute right-5 top-14 z-10 w-[380px] gap-1 rounded-(--radius-panel) border border-border bg-card p-4 shadow-xl">
      <View class="flex-row items-center justify-between pb-2">
        <Text class="text-[13px] font-semibold text-foreground">剪贴板设置</Text>
        <Text class="text-[10px] text-ink-3">标题栏 · 设置 · 打开</Text>
      </View>

      <Text class="pb-1 pt-2 text-[10.5px] text-ink-3">采集内容</Text>
      <SettingRow label="文本">
        <Toggle checked={prefs().clipboardCaptureText} label="采集文本" onChange={(v) => patchPrefs({ clipboardCaptureText: v })} />
      </SettingRow>
      <SettingRow label="图片">
        <Toggle checked={prefs().clipboardCaptureImage} label="采集图片" onChange={(v) => patchPrefs({ clipboardCaptureImage: v })} />
      </SettingRow>
      <SettingRow label="文件" last>
        <Toggle checked={prefs().clipboardCaptureFiles} label="采集文件" onChange={(v) => patchPrefs({ clipboardCaptureFiles: v })} />
      </SettingRow>

      <View class="gap-1 border-t border-border pt-3">
        <Text class="text-[11px] text-ink-2">文本长度上限</Text>
        <Segmented
          value={String(prefs().clipboardMaxLen)}
          options={[
            { value: "4096", label: "4k" },
            { value: "20480", label: "20k" },
            { value: "102400", label: "100k" },
          ]}
          onChange={(v) => patchPrefs({ clipboardMaxLen: Number(v) as 4096 | 20480 | 102400 })}
        />
        <Text class="text-[10px] text-ink-3">超出部分截断，正文预览显示省略标记</Text>
      </View>

      <View class="gap-1 border-t border-border pt-3">
        <Text class="text-[11px] text-ink-2">过滤规则</Text>
        <View class="rounded-(--radius-control) border border-border bg-background px-2 py-1.5">
          <Text class="font-mono text-[10.5px] text-ink-2">{(prefs().clipboardFilterRules ?? []).join("\n") || "（无）"}</Text>
        </View>
        <View class="flex-row items-center justify-between">
          <Text class="text-[10px] text-ink-3">每行一条，或用 | 分隔 · 命中即跳过不记录</Text>
          <TextButton label="清空规则" tone="danger" onPress={() => patchPrefs({ clipboardFilterRules: [] })} />
        </View>
      </View>

      <View class="gap-1 border-t border-border pt-3">
        <Text class="text-[11px] text-ink-2">打开快捷键</Text>
        <View class="flex-row items-center gap-2">
          <View class="rounded-(--radius-control) border border-primary bg-card px-3 py-1.5">
            <Text class="text-[11px] text-foreground">{formatShortcut(prefs().clipboardKey)}</Text>
          </View>
          <View class={control.button} onPress={() => model.notice.set("快捷键已保存，立即生效")}>
            <Text class="text-[11px] text-primary-foreground">保存快捷键</Text>
          </View>
        </View>
        <Text class="text-[10px] text-ink-3">点输入框后直接按组合键即可重新绑定</Text>
      </View>

      <View class="flex-row items-center justify-between border-t border-border pt-3">
        <Text class="text-[10px] text-ink-3">{historyCount("all")} 条记录  ·  占用 {(historyCount("all") * 0.05).toFixed(1)} MB</Text>
        <TextButton label="清空全部历史" tone="danger" onPress={() => { model.settingsOpen.set(false); model.confirmClear.set(true); }} />
      </View>
    </View>
  );
}
