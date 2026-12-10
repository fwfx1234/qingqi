// 通用状态层：确认对话框、三态（空 / 加载 / 错误）、结果提示条。
// 结构与度量按设计稿 25（对话框）与 26（三态卡）：13 个插件共用。
import { Text, View } from "nsh";
import type { JSX } from "nsh";

/** 确认对话框：420 宽、14 圆角、22 内边距；取消在左、确认在右，默认焦点在取消。 */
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

/** 空态卡：30 圆环 → 13 标题 → 11 副文案 → 最多一个主操作。 */
export function EmptyView(props: { title: string; hint?: string; action?: JSX.Element; symbol?: string; danger?: boolean }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-10">
      <View
        class="h-[30px] w-[30px] items-center justify-center rounded-full"
        classList={{ "bg-destructive/[0.08]": props.danger ?? false, "bg-secondary": !(props.danger ?? false) }}
      >
        <Text
          class="text-[13px] leading-[19px]"
          classList={{ "text-destructive": props.danger ?? false, "text-ink-3": !(props.danger ?? false) }}
        >
          {props.symbol ?? "○"}
        </Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-center text-[11px] leading-[16px] text-ink-2" style={{ numberOfLines: 2 }}>
          {props.hint ?? ""}
        </Text>
      </If>
      {props.action}
    </View>
  );
}

/** 错误态：一行原因 + 重试。 */
export function ErrorView(props: { reason: string; onRetry?: () => void }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 px-6 py-10">
      <View class="h-[30px] w-[30px] items-center justify-center rounded-full bg-destructive/[0.08]">
        <Text class="text-[13px] leading-[19px] text-destructive">!</Text>
      </View>
      <Text class="text-[13px] leading-[19px] font-semibold text-foreground">加载失败</Text>
      <Text class="text-center text-[11px] leading-[16px] text-ink-2">{props.reason}</Text>
      <If when={props.onRetry}>
        <Text class="pt-1 text-[11px] leading-[16px] text-primary" onPress={() => props.onRetry?.()}>
          重试
        </Text>
      </If>
    </View>
  );
}

/** 骨架屏：加载态不用居中 spinner，避免布局跳动。 */
export function SkeletonRows(props: { rows?: number }) {
  return (
    <View class="gap-2 p-4">
      <Each of={Array.from({ length: props.rows ?? 4 }, (_, index) => index)} key={(index) => index}>
        {(index) => (
          <View class="flex-row items-center gap-3 rounded-[10px] bg-muted/60 px-3 py-3">
            <View class="h-6 w-6 rounded-[6px] bg-muted" />
            <View class="flex-1 gap-1.5">
              <View class="h-2.5 rounded-full bg-muted" style={{ width: index() % 2 === 0 ? 220 : 160 }} />
              <View class="h-2 w-32 rounded-full bg-muted/70" />
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

/** 执行结果 / 状态提示：一行文字，底部或顶部常驻。 */
export function Notice(props: { text: string; tone?: "primary" | "danger" | "muted" }) {
  return (
    <If when={Boolean(props.text)}>
      <Text
        class="text-[11px] leading-[16px]"
        classList={{
          "text-primary": (props.tone ?? "primary") === "primary",
          "text-destructive": props.tone === "danger",
          "text-ink-3": props.tone === "muted",
        }}
        style={{ numberOfLines: 1 }}
      >
        {props.text}
      </Text>
    </If>
  );
}
