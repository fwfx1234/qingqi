// 防窥屏：一层盖住整块屏幕的遮罩窗口（设计稿 15 的轻量卡）。
// 遮罩在 ./PeepOverlay，状态与副作用在 ./use-anti-peep，这里只组合设置卡与状态栏。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { SettingRow, StatusBar, TextButton, Toggle } from "../../src/ui/Controls";
import type { PluginContext } from "../../src/sdk/types";
import { useAntiPeep } from "./use-anti-peep";

export function AntiPeep(props: { ctx: PluginContext }) {
  const model = useAntiPeep(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="gap-4 px-6 py-5">
        <View class="rounded-(--radius-card) border border-border bg-card px-4">
          <SettingRow label="防窥密码" hint="留空则遮罩上回车即可退出；密码只存在本机">
            <Input
              value={model.password()}
              onChange={({ value }) => model.password.set(value)}
              onBlur={model.savePassword}
              placeholder="可留空"
              class="w-40 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[12px] text-foreground"
            />
          </SettingRow>
          <SettingRow
            label="自定义图片"
            hint={model.image() ? model.image() : "未选择时用深色遮罩；选中的图片会铺满整块屏幕"}
          >
            <View class="flex-row items-center gap-2">
              <TextButton label={model.image() ? "换一张" : "选择图片"} tone="muted" onPress={model.chooseImage} />
              <If when={Boolean(model.image())}>
                <TextButton label="清除" tone="muted" onPress={model.clearImage} />
              </If>
            </View>
          </SettingRow>
          <SettingRow label="跟随系统深色" hint="遮罩固定深色，避免亮底暴露内容" last>
            <Toggle checked={true} onChange={() => {}} disabled />
          </SettingRow>
        </View>

        <View class="items-center gap-2 rounded-(--radius-card) border border-border bg-card px-4 py-6">
          <Text class="text-[13px] font-semibold text-foreground">{model.running() ? "防窥中" : "准备就绪"}</Text>
          <Text class="text-center text-[11px] text-ink-3">
            遮罩覆盖整块屏幕，Esc 不生效；退出需要密码或退出应用。
          </Text>
          <TextButton
            label={model.running() ? "解除遮罩" : "开始防窥"}
            onPress={model.running() ? model.stop : model.start}
          />
        </View>
      </View>

      <StatusBar
        left={model.notice() || "遮罩层在任何应用之上"}
        right={<Text class="text-[10px] text-primary">{model.running() ? "运行中" : "空闲"}</Text>}
      />
    </View>
  );
}
