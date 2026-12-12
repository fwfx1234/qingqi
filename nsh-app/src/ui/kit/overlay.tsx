// 设计系统控件库（七）：浮层与表单行。
//
// 浮层面板 420 宽 / 14 圆角，可拆头/体/脚；表单行 92 宽标签 + 值。
import { Text, View } from "nsh";
import type { JSX } from "nsh";

/** 浮层面板（`.popover`）：420 宽、14 圆角、可拆头/体/脚。 */
export function Popover(props: {
  title: string;
  children: JSX.Element;
  footer?: JSX.Element;
  onClose?: () => void;
  width?: number;
}) {
  return (
    <View
      class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 70 }}
      onPress={props.onClose}
    >
      <View
        class="rounded-[14px] border border-input bg-card shadow-2xl"
        style={{ width: props.width ?? 420 }}
        onPress={() => {}}
      >
        <View class="flex-row items-center border-b border-border px-[18px] py-3.5">
          <Text class="flex-1 text-[13px] leading-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
            {props.title}
          </Text>
          <If when={props.onClose}>
            <Text class="text-[13px] text-ink-3" onPress={props.onClose}>
              ✕
            </Text>
          </If>
        </View>
        <View class="gap-3 px-[18px] py-4">{props.children}</View>
        <If when={props.footer}>
          <View class="flex-row justify-end gap-2.5 border-t border-border px-[18px] py-3">{props.footer}</View>
        </If>
      </View>
    </View>
  );
}

/** 表单行：92 宽标签 + 值（`.form-row`）。 */
export function FormRow(props: { label: string; w?: number; children?: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-3">
      <Text
        class="shrink-0 text-[12px] leading-[17px] text-ink-2"
        style={{ numberOfLines: 1, width: props.w ?? 92 }}
      >
        {props.label}
      </Text>
      {props.children}
    </View>
  );
}
