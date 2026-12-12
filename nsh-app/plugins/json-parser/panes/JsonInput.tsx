// 去描边的输入控件：复用于工具栏路径输入与左栏 JSON 源。
//
// 值通过访问器传入，让内部 Input 的 JSX 直接读 signal；描边由外层容器负责，
// 这样同一个控件既能融进 32 高的 field，也能铺满源面板。
import { Input } from "nsh/base";
import type { JSX } from "nsh";

/** 去描边输入框。 */
export function JsonInput(props: {
  value: () => string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  multiline?: boolean;
  placeholder?: string;
  testID?: string;
}): JSX.Element {
  return (
    <Input
      testID={props.testID}
      value={props.value()}
      onChange={(e: { value: string }) => props.onChange(e.value)}
      onKeyDown={(e: { key: string; modifiers: { platform: boolean } }) => {
        if (e.key === "Enter" && (!props.multiline || e.modifiers.platform)) props.onSubmit?.();
      }}
      multiline={props.multiline ?? false}
      placeholder={props.placeholder ?? ""}
      class={
        props.multiline
          ? "flex-1 rounded-[6px] border border-transparent bg-transparent px-2 py-2 font-mono text-[12px] leading-[17px] text-ink-2"
          : "flex-1 border-0 bg-transparent font-mono text-[12px] leading-[17px] text-foreground"
      }
    />
  );
}
