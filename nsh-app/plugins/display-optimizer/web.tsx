// web 目标入口：把同一份界面打成可下载的插件包（docs/distribution.md）。
// 宿主里跑时用 src/host/PluginWeb.tsx，这里只用 nsh 的 web 打包器做静态站点。
import plugin from "./index";
import { mountWebPlugin } from "../../src/sdk/web-entry";

mountWebPlugin("com.qingqi.display-optimizer", plugin);
