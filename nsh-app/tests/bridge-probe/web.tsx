// web 目标入口：打成一个真正的 `.nshplug`，用 SDK 的桥（src/sdk/web-bridge.ts）跑。
import plugin from "./index";
import { mountWebPlugin } from "../../src/sdk/web-entry";

mountWebPlugin("com.qingqi.bridge-probe", plugin);
