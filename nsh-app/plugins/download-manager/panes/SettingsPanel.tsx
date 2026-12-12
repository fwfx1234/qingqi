// 设置条与设置面板（设计稿 s09b）：并发 / 限速、保存目录、计划任务、
// 默认优先级、代理 URL、全局请求头。所有改动都写回宿主设置。
import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Segmented, TextButton } from "../../../src/ui/Controls";
import type { DownloadModel } from "../model";

/** 设置条 + 展开后的设置面板。 */
export function SettingsPanel(props: { model: DownloadModel }) {
  const model = props.model;
  const settings = model.settings;
  return (
    <If when={settings.settingsOpen()}>
      {/* 设置条：并发数与限速 */}
      <View class="flex-row items-center gap-4 border-b border-border bg-muted px-4 py-2">
        <Text class="text-[10.5px] text-ink-3">并发数</Text>
        <Segmented
          options={[
            { value: "1", label: "1" },
            { value: "2", label: "2" },
            { value: "3", label: "3" },
            { value: "5", label: "5" },
          ]}
          value={String(settings.concurrency())}
          onChange={(value) => settings.setConcurrency(Number(value))}
        />
        <Text class="text-[10.5px] text-ink-3">限速</Text>
        <Segmented
          options={[
            { value: "不限", label: "不限" },
            { value: "1", label: "1 MB/s" },
            { value: "5", label: "5 MB/s" },
          ]}
          value={String(settings.speedLimit())}
          onChange={(value) => settings.setSpeedLimit(Number(value))}
        />
      </View>

      {/* 设置面板：保存目录 / 计划任务 / 优先级 / 代理 / 全局请求头。 */}
      <Scroll class="max-h-[300px] shrink-0 border-b border-border bg-muted">
        <View class="gap-2 px-4 py-3">
          <View class="flex-row items-center gap-3">
            <Text class="w-24 text-[10.5px] text-ink-3">保存目录</Text>
            <Input
              testID="download-dir"
              value={settings.targetDir()}
              onChange={({ value }) => settings.targetDir.set(value)}
              onBlur={settings.saveDir}
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
            />
            <TextButton label="打开目录" tone="muted" onPress={() => void model.downloads.openDir()} />
          </View>

          <View class="flex-row items-center gap-3">
            <Text class="w-24 text-[10.5px] text-ink-3">计划任务</Text>
            <Segmented
              options={[
                { value: "立即开始", label: "立即开始" },
                { value: "夜间 22:00 – 06:00", label: "夜间 22:00 – 06:00" },
              ]}
              value={settings.schedule()}
              onChange={(value) => settings.setSchedule(value as "立即开始" | "夜间 22:00 – 06:00")}
            />
            <Text class="text-[10px] text-ink-3">到点自动开始 · 暂停/队列跨天延续</Text>
          </View>

          <View class="flex-row items-center gap-3">
            <Text class="w-24 text-[10.5px] text-ink-3">默认优先级</Text>
            <Segmented
              options={[
                { value: "高", label: "高" },
                { value: "普通", label: "普通" },
                { value: "低", label: "低" },
              ]}
              value={settings.priority()}
              onChange={(value) => settings.setPriority(value as "高" | "普通" | "低")}
            />
            <Text class="text-[10px] text-ink-3">新任务按这个优先级排队</Text>
          </View>

          <View class="flex-row items-center gap-3">
            <Text class="w-24 text-[10.5px] text-ink-3">代理 URL</Text>
            <Input
              testID="download-proxy"
              value={settings.proxy()}
              onChange={({ value }) => settings.proxy.set(value)}
              onBlur={settings.saveProxy}
              placeholder="socks5://127.0.0.1:7890"
              class="flex-1 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-[11px] text-foreground"
            />
            <Text class="text-[10px] text-ink-3">留空为直连</Text>
          </View>

          <View class="gap-1">
            <Text class="text-[10.5px] text-ink-3">全局请求头（一行一条 `Key: Value`）</Text>
            <Input
              testID="download-headers"
              value={settings.headers()}
              onChange={({ value }) => settings.headers.set(value)}
              onBlur={settings.saveHeaders}
              multiline
              placeholder={"User-Agent: Mozilla/5.0 (Macintosh…)\nReferer: https://www.example.com/"}
              class="h-[64px] rounded-(--radius-control) border border-input bg-card px-2 py-1 font-mono text-[10.5px] text-foreground"
            />
          </View>

          <Text class="text-[10px] text-ink-3">修改即时生效 · 仅本机生效</Text>
        </View>
      </Scroll>
    </If>
  );
}
