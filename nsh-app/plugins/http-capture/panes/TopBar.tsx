// 顶部工具条：代理启停、系统代理接管、规则/弱网入口、端口、复制/导出/清空。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { CaptureModel } from "../model";

/** 第一行工具条。 */
export function TopBar(props: { model: CaptureModel }) {
  const model = props.model;
  return (
    <View class="flex-row items-center gap-3 border-b border-border px-4 py-2.5">
      <Text
        class="text-[11px]"
        classList={{ "text-primary": model.recording(), "text-ink-3": !model.recording() }}
        onPress={() => void model.toggleRecording()}
      >
        {model.recording() ? "■ 停止代理" : "▶ 启动代理"}
      </Text>
      <Text
        class="text-[11px]"
        classList={{ "text-primary": model.systemProxy(), "text-ink-3": !model.systemProxy() }}
        onPress={() => void model.toggleSystemProxy()}
      >
        {model.systemProxy() ? "● 系统代理已指向本机" : "○ 系统代理未接管"}
      </Text>
      <Text
        testID="capture-https-toggle"
        class="text-[11px]"
        classList={{ "text-primary": model.httpsDecrypt(), "text-ink-3": !model.httpsDecrypt() }}
        onPress={() => void model.toggleHttps()}
      >
        {model.httpsDecrypt() ? "◇ HTTPS 解密：开" : "◇ HTTPS 解密：关"}
      </Text>
      <Text
        testID="capture-ca-export"
        class="text-[10px] text-ink-2 underline"
        onPress={() => void model.exportCa()}
      >
        导出 CA
      </Text>
      <View
        testID="capture-rules-open"
        class="rounded-(--radius-control) border border-border px-2 py-0.5"
        onPress={() => void model.openRules()}
      >
        <Text class="text-[10px] text-ink-2">规则 {model.rules().length} 条</Text>
      </View>
      <View
        testID="capture-delay-open"
        class="rounded-(--radius-control) border border-border px-2 py-0.5"
        onPress={() => void model.openRules()}
      >
        <Text class="text-[10px] text-ink-2">{model.delayMs() > 0 ? `弱网 ${model.delayMs()} ms` : "弱网 关闭"}</Text>
      </View>
      <If when={model.held().length > 0}>
        <Text
          testID="capture-held"
          class="rounded-(--radius-control) bg-[#FBF3E6] px-2 py-0.5 text-[10px] text-warning"
          onPress={() => void model.openRules()}
        >
          {`${model.held().length} 条请求已断点暂停`}
        </Text>
      </If>
      <View class="flex-1" />
      <Text class="text-[10px] text-ink-3">端口</Text>
      <Input
        value={String(model.port())}
        onChange={({ value }) => {
          const next = Number(value);
          if (next >= 1024 && next <= 65535) model.port.set(next);
        }}
        class="w-16 rounded-(--radius-control) border border-input bg-card px-2 py-1 text-center text-[10px] text-foreground"
        testID="capture-port"
      />
      <TextButton label="复制地址" tone="muted" onPress={() => void model.copyProxy()} />
      <TextButton label="导出 HAR" tone="muted" onPress={() => void model.exportHar()} />
      <TextButton label="清空" tone="danger" onPress={() => void model.clear()} />
    </View>
  );
}
