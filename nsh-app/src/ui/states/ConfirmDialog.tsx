// 确认对话框：420 宽、14 圆角、22 内边距；取消在左、确认在右，默认焦点在取消。
// 结构按设计稿 25，13 个插件共用。
import { Text, View } from "nsh";

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <If when={props.open}>
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
        class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
        onPress={props.onCancel}
      >
        <View
          class="w-[420px] gap-3.5 rounded-[14px] border border-border bg-card p-[22px] shadow-2xl"
          onPress={() => {}}
        >
          <View
            class="h-9 w-9 items-center justify-center rounded-full"
            classList={{
              "bg-destructive/[0.08]": props.danger ?? false,
              "bg-success/10": !(props.danger ?? false),
            }}
          >
            <Text
              class="text-[17px] leading-[22px] font-semibold"
              classList={{
                "text-destructive": props.danger ?? false,
                "text-success": !(props.danger ?? false),
              }}
            >
              {props.danger ? "!" : "✓"}
            </Text>
          </View>
          <View class="gap-1.5">
            <Text class="text-[15px] leading-[22px] font-semibold text-foreground">{props.title}</Text>
            <Text class="text-[12px] leading-[17px] text-ink-2">{props.body}</Text>
          </View>
          <View class="flex-row justify-end gap-2.5 border-t border-border pt-3.5">
            <View class="rounded-[6px] border border-input bg-card px-3 py-[5px]" onPress={props.onCancel}>
              <Text class="text-[12px] leading-[17px] text-foreground">{props.cancelLabel ?? "取消"}</Text>
            </View>
            <View
              class="rounded-[6px] px-3 py-[5px]"
              classList={{
                "bg-destructive": props.danger ?? false,
                "bg-primary": !(props.danger ?? false),
              }}
              onPress={props.onConfirm}
            >
              <Text class="text-[12px] leading-[17px] font-semibold text-primary-foreground">
                {props.confirmLabel ?? "确认"}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </If>
  );
}
