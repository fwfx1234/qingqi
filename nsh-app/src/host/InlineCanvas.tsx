// 内联画布：启动器内嵌的插件渲染区（对齐 uTools 的 BrowserView）。
//
// 顶栏不在这里：内联插件的 header 由启动器承载（见 ./launcher/InlineHeader），
// 画布只负责插件内容，避免进入内联后出现「启动器搜索栏 + 画布顶栏」两层。
import { View } from "nsh";
import type { InlineSession } from "../core/runtime";
import { InlinePluginView } from "./InlinePluginView";

export function InlineCanvas(props: { session: InlineSession }) {
  return (
    <View class="flex-1 flex-col overflow-hidden bg-background">
      <InlinePluginView session={props.session} />
    </View>
  );
}
