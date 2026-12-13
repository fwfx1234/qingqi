// 工作台顶部：标题条 + 安装条。
//
// 安装只保留两条本地路径：粘贴/输入路径后「安装」，或直接选文件 / 选文件夹。
// 原来的「加载外置插件」与「浏览 Release」收进标题条，不再和安装动作抢同一行。
// 文件和文件夹用两个独立选择器：Windows 上系统不支持「文件或文件夹」二合一。
import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import { prefs, patchPrefs } from "../../core/prefs";
import { Btn, BtnText } from "../../ui/kit";
import type { WorkbenchModel } from "./model";

/** 工具条：标题 + 目录 / Release / 重新加载。 */
export function WorkbenchToolbar(props: { model: WorkbenchModel }) {
  return (
    <View class="flex-row items-center gap-2 border-b border-border px-5 py-3">
      <Text class="text-[13px] font-semibold text-foreground">插件工作台</Text>
      <Text class="text-[11px] text-ink-3">安装 / 管理 / 测试插件</Text>
      <View class="flex-1" />
      <BtnText
        label={`签名校验 ${prefs().verifyPluginSignatures ? "开" : "关"}`}
        tone="muted"
        testID="plugin-signature-toggle"
        onPress={() => patchPrefs({ verifyPluginSignatures: !prefs().verifyPluginSignatures })}
      />
      <BtnText label="Release 索引" tone="muted" testID="plugin-index-load" onPress={props.model.browseIndex} />
      <Btn label="插件目录" compact testID="plugin-open-dir" onPress={props.model.openDir} />
      <Btn label="重新加载" compact onPress={() => void props.model.reload()} />
    </View>
  );
}

/** 安装条：本地包路径，或 Release 上的下载地址；也可以直接选文件 / 选文件夹。 */
export function InstallBar(props: { model: WorkbenchModel }) {
  const model = props.model;
  return (
    <View class="flex-row items-center gap-2 border-b border-border bg-muted/40 px-5 py-2.5">
      <Text class="shrink-0 text-[11px] text-ink-2">安装插件包</Text>
      <Input
        testID="plugin-source"
        value={model.sourceText()}
        onChange={({ value }) => model.sourceText.set(value)}
        placeholder=".nshpkg 路径或下载地址"
        class="h-8 flex-1 rounded-(--radius-control) border border-input bg-card px-2.5 font-mono text-[11px] text-foreground"
      />
      <Button
        testID="plugin-install"
        class="rounded-(--radius-control) bg-primary px-3 py-1.5"
        onPress={() => void model.installSource()}
      >
        <Text class="text-[11.5px] text-primary-foreground">安装</Text>
      </Button>
      <BtnText label="选择文件" testID="plugin-pick-file" onPress={() => void model.installPicked("file")} />
      <BtnText label="选择文件夹" testID="plugin-pick-folder" onPress={() => void model.installPicked("folder")} />
    </View>
  );
}
