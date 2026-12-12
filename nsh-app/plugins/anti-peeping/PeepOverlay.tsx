// 防窥遮罩窗口：整块屏幕的覆盖层，时钟 + 密码输入 + 退出入口。
//
// 遮罩与主窗口分离，Esc 不能关；只有输入密码或点「临时解除」才退出。
// 密码与图片用访问器传入：遮罩打开期间设置变化也能立即反映到占位文案与背景。
import { Image, Text, View, effect, signal } from "nsh";
import { Input } from "nsh/base";
import { Window, displays } from "nsh/desktop";

/** 当前时间 `HH:MM`。 */
function nowLabel(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 遮罩窗口内容。 */
export function PeepOverlay(props: { password: () => string; image: () => string; onExit: () => void }) {
  const clock = signal(nowLabel());
  const input = signal("");
  const error = signal("");

  // 时钟只在遮罩打开期间存在，窗口关闭时必须清掉定时器。
  effect(() => {
    const timer = setInterval(() => clock.set(nowLabel()), 15_000);
    return () => clearInterval(timer);
  });

  const unlock = () => {
    if (!props.password() || input() === props.password()) {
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
      <If when={Boolean(props.image())}>
        <Image
          src={`file://${props.image()}`}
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
        placeholder={props.password() ? "输入防窥密码" : "回车退出"}
        masked
        autoFocus
        class="w-56 rounded-(--radius-control) border border-[#403E38] bg-[#1C1C1A] px-3 py-2 text-center text-[14px] text-[#F2EFE9]"
      />
      <If when={Boolean(error())}>
        <Text class="text-[11px] text-[#D47B6A]">{error()}</Text>
      </If>
      <Text class="text-[10.5px] text-[#6F6B64]" onPress={props.onExit}>
        {props.password() ? "忘记密码时退出应用即可解除" : "点此临时解除"}
      </Text>
    </View>
  );
}

/**
 * 打开遮罩窗口。
 *
 * 窗口尺寸取第一块显示器，读不到时退回 1440×900；窗口配置与内容放在同一处，
 * 模型只负责调用，避免把 Window.open 的细节散到设置界面。
 */
export function openPeepOverlay(props: { password: () => string; image: () => string; onExit: () => void }) {
  const display = displays()[0];
  const size = display ? display.bounds.size : { width: 1440, height: 900 };
  Window.open(
    () => <PeepOverlay password={props.password} image={props.image} onExit={props.onExit} />,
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
}
