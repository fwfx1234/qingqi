// 生成文件：插件静态元数据汇总。注册/搜索阶段只读这里，不加载插件实现。
// 由 scripts/gen-manifests.py 维护，请勿手改。
import type { PluginManifest, FeatureDescriptor } from "../src/sdk/types";

export interface PluginMeta {
  id: string;
  manifest: PluginManifest;
  features: FeatureDescriptor[];
}

import { id as id_anti_peeping, manifest as m_anti_peeping, features as f_anti_peeping } from "./anti-peeping/manifest";
import { id as id_api_debugger, manifest as m_api_debugger, features as f_api_debugger } from "./api-debugger/manifest";
import { id as id_display_optimizer, manifest as m_display_optimizer, features as f_display_optimizer } from "./display-optimizer/manifest";
import { id as id_download_manager, manifest as m_download_manager, features as f_download_manager } from "./download-manager/manifest";
import { id as id_http_capture, manifest as m_http_capture, features as f_http_capture } from "./http-capture/manifest";
import { id as id_image_compress, manifest as m_image_compress, features as f_image_compress } from "./image-compress/manifest";
import { id as id_json_parser, manifest as m_json_parser, features as f_json_parser } from "./json-parser/manifest";
import { id as id_qr_code, manifest as m_qr_code, features as f_qr_code } from "./qr-code/manifest";
import { id as id_quick_launch, manifest as m_quick_launch, features as f_quick_launch } from "./quick-launch/manifest";
import { id as id_sample_template, manifest as m_sample_template, features as f_sample_template } from "./sample-template/manifest";
import { id as id_ssh, manifest as m_ssh, features as f_ssh } from "./ssh/manifest";

export const MANIFESTS: PluginMeta[] = [
  { id: id_anti_peeping, manifest: m_anti_peeping, features: f_anti_peeping },
  { id: id_api_debugger, manifest: m_api_debugger, features: f_api_debugger },
  { id: id_display_optimizer, manifest: m_display_optimizer, features: f_display_optimizer },
  { id: id_download_manager, manifest: m_download_manager, features: f_download_manager },
  { id: id_http_capture, manifest: m_http_capture, features: f_http_capture },
  { id: id_image_compress, manifest: m_image_compress, features: f_image_compress },
  { id: id_json_parser, manifest: m_json_parser, features: f_json_parser },
  { id: id_qr_code, manifest: m_qr_code, features: f_qr_code },
  { id: id_quick_launch, manifest: m_quick_launch, features: f_quick_launch },
  { id: id_sample_template, manifest: m_sample_template, features: f_sample_template },
  { id: id_ssh, manifest: m_ssh, features: f_ssh },
];
