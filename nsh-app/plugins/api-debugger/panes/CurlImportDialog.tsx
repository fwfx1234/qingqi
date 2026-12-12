// cURL 导入弹层（设计稿 s22）：粘贴 → 解析 → 预览 → 导入到集合。
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { TextButton } from "../../../src/ui/Controls";
import type { ApiModel } from "../model";

/** cURL 导入弹层。 */
export function CurlImportDialog(props: { model: ApiModel }) {
  const curl = props.model.curl;
  const parsed = () => curl.parsed();

  return (
    <If when={curl.open()}>
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}
        class="items-center justify-center bg-[rgba(20,20,19,0.16)]"
        onPress={curl.closeDialog}
      >
        <View
          testID="curl-import"
          class="w-[520px] gap-3 rounded-[14px] border border-border bg-card p-[22px] shadow-2xl"
          onPress={() => {}}
        >
          <View class="flex-row items-center gap-2">
            <Text class="text-[15px] leading-[22px] font-semibold text-foreground">cURL 导入</Text>
            <View class="flex-1" />
            <Text class="text-[10.5px] text-ink-3">esc 关闭</Text>
          </View>
          <Text class="text-[11px] leading-[16px] text-ink-2">粘贴 cURL 命令，解析后导入到集合。</Text>

          <Input
            testID="curl-input"
            value={curl.text()}
            onChange={({ value }) => {
              curl.text.set(value);
              curl.parsed.set(null);
              curl.error.set("");
            }}
            multiline
            placeholder="curl -X POST 'https://api.example.com/v1/orders' -H 'Authorization: Bearer {{token}}'"
            class="h-[120px] rounded-(--radius-control) border border-input bg-card px-3 py-2 font-mono text-[11px] text-foreground"
          />

          <View class="flex-row items-center gap-2">
            <TextButton label="解析" tone="muted" onPress={curl.parse} />
            <If when={Boolean(parsed())}>
              <Text class="text-[10.5px] text-success">
                {`解析成功：${parsed()?.method ?? ""} ${parsed()?.path ?? ""} · ${
                  parsed()?.headers.length ?? 0
                } 个请求头 · ${parsed()?.variables.length ?? 0} 个变量`}
              </Text>
            </If>
            <If when={Boolean(curl.error())}>
              <Text class="text-[10.5px] text-destructive" style={{ numberOfLines: 2 }}>
                {`解析失败：${curl.error()}`}
              </Text>
            </If>
          </View>

          <If when={Boolean(parsed())}>
            <View class="gap-1 rounded-(--radius-control) bg-muted px-3 py-2">
              <View class="flex-row gap-2">
                <Text class="w-12 text-[10px] text-ink-3">方法</Text>
                <Text class="text-[11px] font-semibold text-foreground">{parsed()?.method ?? ""}</Text>
              </View>
              <View class="flex-row gap-2">
                <Text class="w-12 text-[10px] text-ink-3">URL</Text>
                <Text class="flex-1 text-[11px] text-ink-2" style={{ numberOfLines: 1 }}>
                  {parsed()?.url ?? ""}
                </Text>
              </View>
              <View class="flex-row gap-2">
                <Text class="w-12 text-[10px] text-ink-3">Headers</Text>
                <Text class="flex-1 text-[11px] text-ink-2">{`${parsed()?.headers.length ?? 0} 条`}</Text>
              </View>
              <If when={(parsed()?.variables.length ?? 0) > 0}>
                <View class="flex-row gap-2">
                  <Text class="w-12 text-[10px] text-ink-3">变量</Text>
                  <Text class="flex-1 font-mono text-[10.5px] text-primary">
                    {(parsed()?.variables ?? []).map((name) => `{{${name}}}`).join(" ")}
                  </Text>
                </View>
              </If>
            </View>
          </If>

          <View class="flex-row justify-end gap-2.5 border-t border-border pt-3">
            <View class="rounded-[6px] border border-input bg-card px-3 py-[5px]" onPress={curl.closeDialog}>
              <Text class="text-[12px] leading-[17px] text-foreground">取消</Text>
            </View>
            <View
              class="rounded-[6px] px-3 py-[5px]"
              classList={{ "bg-primary": Boolean(parsed()), "bg-muted": !parsed() }}
              onPress={curl.importIntoCollection}
            >
              <Text
                class="text-[12px] leading-[17px] font-semibold"
                classList={{ "text-primary-foreground": Boolean(parsed()), "text-ink-3": !parsed() }}
              >
                导入到集合
              </Text>
            </View>
          </View>
        </View>
      </View>
    </If>
  );
}
