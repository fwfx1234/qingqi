// 设计系统控件库（一）：基础排版。
//
// 度量与观感逐项对齐 docs/design/refactor/03-ui-design.html；
// 字号 11/12/13/15/20，行高 16/17/19/22/28（固定 px，抵消字体 ascender 差异）。
import { Text } from "nsh";

/** 小节标题：11px 大写字距标签，等同于设计稿 `.sec-label`。 */
export function SecLabel(props: { text: string; class?: string }) {
  return (
    <Text class={"text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3 " + (props.class ?? "")}>
      {props.text}
    </Text>
  );
}

/** 单行文本：超长省略，不折行（设计稿所有标题/副标题的默认行为）。 */
export function Line(props: { text: string; class?: string }) {
  return (
    <Text class={props.class} style={{ numberOfLines: 1 }}>
      {props.text}
    </Text>
  );
}
