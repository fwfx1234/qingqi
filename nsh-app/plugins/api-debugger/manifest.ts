// 插件静态元数据：数据在 manifest.json，这里只做类型适配。
import type { PluginManifest, FeatureDescriptor } from "../../src/sdk/types";
import meta from "./manifest.json";

export const id: string = meta.id;
export const manifest = meta.manifest as PluginManifest;
export const features = meta.features as FeatureDescriptor[];
