// 工作台顶部：标题条 + 安装条（路径 / 选择本地包或文件夹 / 加载外置 / 浏览 Release）。
import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { prefs, patchPrefs } from "../../core/prefs";
import type { WorkbenchModel } from "./model";

/** 工具条：标题 + 重新加载。 */
export function WorkbenchToolbar(props: { model: WorkbenchModel }) {
  return (
    <View class="flex-row items-center gap-3 border-b border-border px-5 py-3">
      <Text class="text-[13px] font-semibold text-foreground">插件工作台</Text>
      <Text class="text-[11px] text-ink-3">安装 / 管理 / 测试插件</Text>
      <View class="flex-1" />
      <Button testID="plugin-signature-toggle" onPress={() => patchPrefs({ verifyPluginSignatures: !prefs().verifyPluginSignatures })}>
        <Text class="text-[11px] text-foreground">{`验证插件签名 ${prefs().verifyPluginSignatures ? "已开启" : "已关闭"}`}</Text>
      </Button>
      <Button
        testID="plugin-open-dir"
        class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
        onPress={props.model.openDir}
      >
        <Text class="text-[11.5px] text-foreground">插件目录</Text>
      </Button>
      <Button class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5" onPress={() => void props.model.reload()}>
        <Text class="text-[11.5px] text-foreground">重新加载</Text>
      </Button>
    </View>
  );
}

/** 安装条：本地插件包路径，或 Release 上的下载地址。 */
export function InstallBar(props: { model: WorkbenchModel }) {
  const model = props.model;
  return (
    <View class="flex-row items-center gap-2 border-b border-border bg-muted/40 px-5 py-2.5">
      <Text class="shrink-0 text-[11px] text-ink-2">安装插件包</Text>
      <Input
        testID="plugin-source"
        value={model.sourceText()}
        onChange={({ value }) => model.sourceText.set(value)}
        placeholder=".nshpkg / 文件夹路径或下载地址"
        class="h-8 flex-1 rounded-(--radius-control) border border-input bg-card px-2.5 font-mono text-[11px] text-foreground"
      />
      <Button
        testID="plugin-install"
        class="rounded-(--radius-control) bg-primary px-3 py-1.5"
        onPress={() => void model.installSource()}
      >
        <Text class="text-[11.5px] text-primary-foreground">安装</Text>
      </Button>
      <Button
        testID="plugin-pick-install"
        class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
        onPress={() => void model.installPicked()}
      >
        <Text class="text-[11.5px] text-foreground">选择本地包/文件夹</Text>
      </Button>
      <Button
        testID="plugin-package-reload"
        class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
        onPress={() => void model.reload()}
      >
        <Text class="text-[11.5px] text-foreground">加载外置插件</Text>
      </Button>
      <Button
        testID="plugin-index-load"
        class="rounded-(--radius-control) border border-border bg-card px-3 py-1.5"
        onPress={model.browseIndex}
      >
        <Text class="text-[11.5px] text-foreground">浏览 Release</Text>
      </Button>
    </View>
  );
}
