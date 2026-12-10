// 窗口外壳：44 高标题栏（系统原生交通灯 + 标题 + 右侧动作）+ 内容区。
// 13 个插件共用同一套外壳，插件只画内容，避免包化后 UI 漂移。
//
// 交通灯由 <Window frame="default" titleBar={{ style: "hidden" }}> 提供，
// 这里用 <TitleBar> 占住系统控件的位置：拖动、双击缩放、按钮命中都交给系统，
// 不再自己画彩色圆点（自绘圆点既没有 hover 符号，也不响应系统手势）。
//
// 度量对齐设计稿 03-ui-design.html `.titlebar`：
// 高 44 / 标题 13 600 / 副标题 11 ink-3 / 底边 1px line / 右侧留 16。
// macOS 左侧留 78 给原生交通灯；Windows 右侧留 138 给系统按钮。
import { Text, View, platform } from "nsh";
import type { JSX } from "nsh";
import { TitleBar } from "nsh/base";
import { currentWindow } from "nsh/desktop";
import { Icon, type IconName } from "./Icon";

/** 兼容旧调用：现在交通灯是原生的，这里只保留一个空壳占位。 */
export function TrafficLights(_props: { closable?: boolean }) {
  return null;
}

/** 标题栏左右让位：mac 让交通灯，win 让系统按钮。 */
const LEAD = platform.os === "macos" ? "pl-[78px]" : "pl-4";
const TRAIL = platform.os === "windows" ? "pr-[138px]" : "pr-4";

export interface ChromeProps {
  title: string;
  subtitle?: string;
  /** 设计图标名，显示在标题左侧。 */
  icon?: IconName;
  /** 标题栏右侧动作。 */
  right?: JSX.Element;
  /** 内容区外的工具栏（40 高，贴在标题栏下方）。 */
  toolbar?: JSX.Element;
  /** 无边框窗口需要可拖动区域。 */
  drag?: boolean;
  children?: JSX.Element;
}

export function Chrome(props: ChromeProps) {
  return (
    <View class="flex-1 flex-col overflow-hidden bg-background">
      <TitleBar class={"h-11 shrink-0 flex-row items-center gap-[10px] border-b border-border bg-card " + LEAD + " " + TRAIL}>
        <If when={props.icon}>
          <Icon name={props.icon ?? "launcher"} size={15} />
        </If>
        <Text class="shrink-0 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
          {props.title}
        </Text>
        <If when={props.subtitle}>
          <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3" style={{ numberOfLines: 1 }}>
            {props.subtitle ?? ""}
          </Text>
        </If>
        <View class="flex-1" />
        {props.right}
      </TitleBar>
      <If when={props.toolbar}>
        <View class="h-10 shrink-0 flex-row items-center gap-4 border-b border-border px-4">
          {props.toolbar}
        </View>
      </If>
      <View class="flex-1 flex-col">{props.children}</View>
    </View>
  );
}

/** 兼容旧页面的页头：back 在独立窗口里关闭窗口。 */
export function ChromeHeader(props: {
  title: string;
  icon?: JSX.Element;
  back?: boolean;
  backLabel?: string;
  right?: JSX.Element | string;
  subtitle?: JSX.Element | string;
  testID?: string;
}) {
  const win = currentWindow();
  return (
    <TitleBar
      class={"h-11 shrink-0 flex-row items-center gap-[10px] border-b border-border bg-card " + LEAD + " " + TRAIL}
      testID={props.testID}
    >
      <If when={props.back}>
        <Text
          class="shrink-0 text-[12px] leading-[17px] text-ink-2 hover:text-foreground"
          onPress={() => (win.main ? win.hide() : win.close())}
        >
          ‹ {props.backLabel ?? "返回"}
        </Text>
      </If>
      {props.icon}
      <Text class="shrink-0 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
        {props.title}
      </Text>
      <If when={props.subtitle}>
        <Text class="shrink-0 text-[11px] leading-[16px] text-ink-3">{props.subtitle as never}</Text>
      </If>
      <View class="flex-1" />
      <If when={props.right}>
        {typeof props.right === "string" ? (
          <Text class="text-[11px] leading-[16px] text-ink-3">{props.right}</Text>
        ) : (
          props.right
        )}
      </If>
    </TitleBar>
  );
}
