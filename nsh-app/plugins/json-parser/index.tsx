// JSON 解析插件：manifest + 视图 + 生命周期。视图在 view.tsx。
import { View } from "nsh";
import { definePlugin } from "../../src/sdk/define";
import { id, manifest, features } from "./manifest";
import { JsonParser } from "./view";

export default definePlugin({
  id,
  manifest,
  contributes: { features },
  render(ctx) {
    return (
      <View class="flex-1 flex-col bg-background">
        <JsonParser ctx={ctx} />
      </View>
    );
  },
  async snapshot() {
    return { windows: [], sessions: [], custom: {} };
  },
});
