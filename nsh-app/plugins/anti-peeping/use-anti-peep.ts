// 防窥屏的设置模型：偏好加载、密码 / 图片、遮罩启停与提示。
//
// 偏好走宿主设置（跟用户走），不直接读宿主的 prefs 模块——独立插件引擎通过宿主通道访问它。
// 遮罩窗口的渲染与窗口配置在 ./PeepOverlay，这里只编排状态与副作用。
import { effect, signal } from "nsh";
import { Window } from "nsh/desktop";
import { IMAGE_FILTER, pickInbox } from "../../src/ui/pick";
import type { PluginContext, Qingqi } from "../../src/sdk/types";
import { openPeepOverlay } from "./PeepOverlay";

/** 防窥屏模型：在 `AntiPeep` 渲染期调用一次。 */
export function useAntiPeep(ctx: PluginContext) {
  const qingqi: Qingqi = ctx.qingqi;
  const running = signal(false);
  const password = signal<string>("");
  const image = signal<string>("");
  const notice = signal("");

  effect(() => {
    void qingqi.settings.get<string>("antiPeepPassword").then((value) => {
      if (typeof value === "string") password.set(value);
    });
    void qingqi.settings.get<string>("antiPeepImage").then((value) => {
      if (typeof value === "string") image.set(value);
    });
  });

  /** 密码在失焦时落库：避免每敲一个字符都写一次设置；提示不等落库，和旧行为一致。 */
  const savePassword = () => {
    void qingqi.settings.set("antiPeepPassword", password());
    notice.set(password() ? "密码已保存" : "已清空密码（回车即可解除）");
  };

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
    openPeepOverlay({
      password,
      image,
      onExit: () => {
        running.set(false);
        Window.get("peep-overlay")?.close();
      },
    });
  };

  const stop = () => {
    running.set(false);
    Window.get("peep-overlay")?.close();
  };

  return {
    running,
    password,
    image,
    notice,
    savePassword,
    chooseImage,
    clearImage,
    start,
    stop,
  };
}

/** 模型类型：设置界面只依赖它。 */
export type AntiPeepModel = ReturnType<typeof useAntiPeep>;
