import plugin from "./index";
import descriptor from "./manifest.json?url";
import { mountPackagePlugin } from "../../src/sdk/package-entry";

mountPackagePlugin(plugin, descriptor);
