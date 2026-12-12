// 生成文件：随宿主编译的插件清单。由 scripts/gen-registry.mjs 维护，请勿手改。
//
// 发布构建只内置剪贴板等 `src/builtin/` 插件，其余插件走 web 插件包（docs/distribution.md）。
import type { PluginDefinition } from "../sdk/types";
import antiPeeping from "../../plugins/anti-peeping/index";
import apiDebugger from "../../plugins/api-debugger/index";
import displayOptimizer from "../../plugins/display-optimizer/index";
import downloadManager from "../../plugins/download-manager/index";
import httpCapture from "../../plugins/http-capture/index";
import imageCompress from "../../plugins/image-compress/index";
import jsonParser from "../../plugins/json-parser/index";
import qrCode from "../../plugins/qr-code/index";
import quickLaunch from "../../plugins/quick-launch/index";
import sampleTemplate from "../../plugins/sample-template/index";
import ssh from "../../plugins/ssh/index";

/** 随宿主编译的插件（内联与独立窗口都用同一套契约）。 */
export const HOST_PLUGINS: PluginDefinition[] = [
  antiPeeping,
  apiDebugger,
  displayOptimizer,
  downloadManager,
  httpCapture,
  imageCompress,
  jsonParser,
  qrCode,
  quickLaunch,
  sampleTemplate,
  ssh,
];
