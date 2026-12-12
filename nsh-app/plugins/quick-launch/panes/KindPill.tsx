// 动作类型标牌：shell 用青瓷实底，python 用警示色，其余青瓷字。
//
// 动作栏与动作抬头共用，避免两处颜色规则漂移。
import { Text, View } from "nsh";
import type { Kind } from "../types";

export function KindPill(props: { kind: Kind }) {
  const solid = props.kind === "shell" ? "bg-accent" : "bg-secondary";
  const ink = props.kind === "python" ? "text-warning" : "text-primary";
  return (
    <View class={"shrink-0 rounded-[4px] px-1.5 py-[2px] " + solid}>
      <Text class={"text-[11px] leading-[16px] font-semibold " + ink}>{props.kind.toUpperCase()}</Text>
    </View>
  );
}
