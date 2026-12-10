// 桥探针（仅测试用，不参与发布）：验证 web 插件 → 宿主 RPC → 回包 的完整闭环。
//
// 判据放在**宿主可观察**的位置：
//   1. 页面把 `qingqi.app.info()` 的结果写进系统剪贴板（宿主进程执行，测试里 `app.clipboard()` 可读）；
//   2. 同时 `setNote` 把摘要推到标题栏（独立窗口截图可肉眼确认）。
import { Text, View, effect, signal } from "nsh";
import { definePlugin } from "../../src/sdk/define";

export default definePlugin({
  id: "com.qingqi.bridge-probe",
  manifest: { name: "桥探针", description: "验证 web 插件与宿主的 RPC", icon: "zap" },
  contributes: {
    features: [{ id: "open", title: "桥探针", description: "验证 RPC 闭环", cmds: ["bridge"] }],
  },
  render(ctx) {
    const status = signal("等待宿主回包…");
    effect(() => {
      void (async () => {
        try {
          const info = await ctx.qingqi.app.info();
          await ctx.qingqi.fs.write("/tmp/qingqi-bridge-probe.json", JSON.stringify(info));
          await ctx.qingqi.clipboard.writeText(`bridge-ok ${info.version} ${info.nshVersion ?? ""}`.trim());
          status.set(`桥通 v${info.version}`);
          ctx.setNote(`桥通 v${info.version}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          status.set(`桥断：${message}`);
          ctx.setNote("桥断");
        }
      })();
    });
    return (
      <View class="flex-1 items-center justify-center bg-background">
        <Text class="text-[13px] leading-[19px] text-ink-2">{status()}</Text>
      </View>
    );
  },
});
