// 外接屏优化：真实的 CoreGraphics 模式表（`qingqi.engines.display`）+ 15 秒未确认自动回滚。
// 布局照设计稿 17：左列显示器、右侧模式表与 HiDPI 开关、底部回滚横幅。
// 状态机在 ./use-display，纯展示函数在 ./format；本文件只负责组合。
import { View } from "nsh";
import { StatusBar } from "../../src/ui/Controls";
import type { PluginContext } from "../../src/sdk/types";
import { useDisplay } from "./use-display";
import { ScreenList } from "./panes/ScreenList";
import { ModeTable } from "./panes/ModeTable";
import { RevertBanner } from "./panes/RevertBanner";

// 保留 view 模块原有的纯函数导出，避免外部引用断开。
export { REVERT_SECS, modeBadge, screenSubtitle, withSystemNames } from "./format";

export function DisplayOptimizer(props: { ctx: PluginContext }) {
  const model = useDisplay(props.ctx);

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row">
        <ScreenList model={model} />
        <ModeTable model={model} />
      </View>

      <RevertBanner model={model} />

      <StatusBar
        left={model.notice() || "选择显示器后可查看与切换模式"}
        right={
          model.screens().length > 0
            ? `${model.modes().length} 个模式  ·  ${model.hidpiCount()} 个 HiDPI`
            : "未检测到外接显示器"
        }
      />
    </View>
  );
}
