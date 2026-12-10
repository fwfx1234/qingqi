// 防窥屏：一层盖住整块屏幕的遮罩窗口（设计稿 15 的轻量卡）。
// 遮罩与主窗口分离，Esc 不能关；只有输入密码或点「临时解除」才退出。
import { Image, Text, View, effect, signal } from "nsh";
import { Input } from "nsh/base";
import { Window, displays } from "nsh/desktop";
import { SettingRow, StatusBar, TextButton, Toggle } from "../../src/ui/Controls";
import { IMAGE_FILTER, pickInbox } from "../../src/ui/pick";
import type { PluginContext, Qingqi } from "../../src/sdk/types";

function nowLabel(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function PeepOverlay(props: { password: string; image: string; onExit: () => void }) {
  const clock = signal(nowLabel());
  const input = signal("");
  const error = signal("");

  effect(() => {
    const timer = setInterval(() => clock.set(nowLabel()), 15_000);
    return () => clearInterval(timer);
  });

  const unlock = () => {
    if (!props.password || input() === props.password) {
      props.onExit();
      Window.get("peep-overlay")?.close();
    } else {
      error.set("密码不正确");
      input.set("");
    }
  };

  return (
    <View class="flex-1 items-center justify-center gap-6 bg-[#141413]">
      {/* 自定义图片铺满（设计稿 15「自定义图片」）；上面盖一层压暗，时钟与输入框才看得清。 */}
      <If when={Boolean(props.image)}>
        <Image
          src={`file://${props.image}`}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, objectFit: "cover" }}
        />
        <View
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          class="bg-[rgba(20,20,19,0.55)]"
        />
      </If>
      <Text class="text-[64px] font-light tracking-widest text-[#F2EFE9]">{clock()}</Text>
      <Text class="text-[12px] text-[#8E8A83]">屏幕已进入防窥模式 · 输入密码退出</Text>
      <Input
        value={input()}
        onChange={({ value }) => input.set(value)}
        onSubmit={unlock}
        placeholder={props.password ? "输入防窥密码" : "回车退出"}
        masked
        autoFocus
        class="w-56 rounded-(--radius-control) border border-[#403E38] bg-[#1C1C1A] px-3 py-2 text-center text-[14px] text-[#F2EFE9]"
      />
      <If when={Boolean(error())}>
        <Text class="text-[11px] text-[#D47B6A]">{error()}</Text>
      </If>
      <Text class="text-[10.5px] text-[#6F6B64]" onPress={props.onExit}>
        {props.password ? "忘记密码时退出应用即可解除" : "点此临时解除"}
      </Text>
    </View>
  );
}

export function AntiPeep(props: { ctx: PluginContext }) {
  const qingqi: Qingqi = props.ctx.qingqi;
  const running = signal(false);
  const password = signal<string>("");
  const image = signal<string>("");
  const notice = signal("");

  // 偏好走宿主设置（跟用户走），不再直接读宿主的 prefs 模块——web 包里没有它。
  effect(() => {
    void qingqi.settings.get<string>("antiPeepPassword").then((value) => {
      if (typeof value === "string") password.set(value);
    });
    void qingqi.settings.get<string>("antiPeepImage").then((value) => {
      if (typeof value === "string") image.set(value);
    });
  });

  /** 选图并校验：必须能被 Rust 解码，避免遮罩层拿到一张打不开的文件。 */
  const chooseImage = async () => {
    try {
      const [picked] = await pickInbox(qingqi, { filters: [IMAGE_FILTER], multiple: false });
      if (!picked) return;
      const probe = await qingqi.media.image.probe(picked.path);
      if (!probe.width || !probe.height) {
        notice.set("这张图片打不开，换一张试试");
        return;
      }
      image.set(picked.path);
      await qingqi.settings.set("antiPeepImage", picked.path);
      notice.set(`已设为遮罩图片 · ${probe.width}×${probe.height}`);
    } catch (error) {
      notice.set(`选择图片失败：${(error as Error)?.message ?? String(error)}`);
    }
  };

  const clearImage = async () => {
    image.set("");
    await qingqi.settings.set("antiPeepImage", "");
    notice.set("已恢复深色遮罩");
  };

  const start = () => {
    if (running()) return;
    running.set(true);
    const display = displays()[0];
    const size = display ? display.bounds.size : { width: 1440, height: 900 };
    Window.open(
      () => (
        <PeepOverlay
          password={password()}
          image={image()}
          onExit={() => {
            running.set(false);
            Window.get("peep-overlay")?.close();
          }}
        />
      ),
      {
        id: "peep-overlay",
        kind: "overlay",
        level: "floating",
        frame: "none",
        transparent: false,
        backdrop: "none",
        shadow: false,
        closable: false,
        closeOnEscape: false,
        closeOnBlur: false,
        focusable: true,
        taskbar: false,
        defaultSize: size,
        defaultPosition: "center",
        defaultMode: "fullScreen",
      }
    );
  };

  const stop = () => {
    running.set(false);
    Window.get("peep-overlay")?.close();
  };

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="gap-4 px-6 py-5">
        <View class="rounded-(--radius-card) border border-border bg-card px-4">
          <SettingRow label="防窥密码" hint="留空则遮罩上回车即可退出；密码只存在本机">
            <Input
              value={password()}
              onChange={({ value }) => password.set(value)}
              onBlur={() => {
                void qingqi.settings.set("antiPeepPassword", password());
                notice.set(password() ? "密码已保存" : "已清空密码（回车即可解除）");
              }}
              placeholder="可留空"
              class="w-40 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[12px] text-foreground"
            />
          </SettingRow>
          <SettingRow label="自定义图片" hint={image() ? image() : "未选择时用深色遮罩；选中的图片会铺满整块屏幕"}>
            <View class="flex-row items-center gap-2">
              <TextButton label={image() ? "换一张" : "选择图片"} tone="muted" onPress={chooseImage} />
              <If when={Boolean(image())}>
                <TextButton label="清除" tone="muted" onPress={clearImage} />
              </If>
            </View>
          </SettingRow>
          <SettingRow label="跟随系统深色" hint="遮罩固定深色，避免亮底暴露内容" last>
            <Toggle checked={true} onChange={() => {}} disabled />
          </SettingRow>
        </View>

        <View class="items-center gap-2 rounded-(--radius-card) border border-border bg-card px-4 py-6">
          <Text class="text-[13px] font-semibold text-foreground">{running() ? "防窥中" : "准备就绪"}</Text>
          <Text class="text-center text-[11px] text-ink-3">
            遮罩覆盖整块屏幕，Esc 不生效；退出需要密码或退出应用。
          </Text>
          <TextButton label={running() ? "解除遮罩" : "开始防窥"} onPress={running() ? stop : start} />
        </View>
      </View>

      <StatusBar
        left={notice() || "遮罩层在任何应用之上"}
        right={<Text class="text-[10px] text-primary">{running() ? "运行中" : "空闲"}</Text>}
      />
    </View>
  );
}
