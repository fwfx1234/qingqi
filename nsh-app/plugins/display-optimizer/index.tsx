// 外接屏优化插件：manifest + 视图 + 生命周期。视图在 view.tsx。
import { View } from "nsh";
import { definePlugin } from "../../src/sdk/define";
import { id, manifest, features } from "./manifest";
import { DisplayOptimizer } from "./view";

export default definePlugin({
  id,
  manifest,
  contributes: { features },
  render(ctx) {
    return (
      <View class="flex-1 flex-col bg-background">
        <DisplayOptimizer ctx={ctx} />
      </View>
    );
  },
  async snapshot() {
    return { windows: [], sessions: [], custom: {} };
  },
});
