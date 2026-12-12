// 关于页：设计稿 18 / 图卡 31 的紧凑左对齐版式（500×420）。
// 版本、构建号来自 appInfo() / BUILD_ID / BUILD_DATE，不写死在视图里。
// 信息收集在 ./about/info，复制 / 检查更新在 ./about/use-about。
import { Text, View, appInfo } from "nsh";
import { BUILD_DATE, BUILD_ID, APP_VERSION } from "../core/version";
import { TextButton } from "../ui/Controls";
import { useAbout } from "./about/use-about";

export function About() {
  const model = useAbout();
  const version = () => appInfo().version ?? APP_VERSION;
  const build = () => `${BUILD_ID}  ·  ${BUILD_DATE}`;

  return (
    <View class="flex-1 flex-col gap-4 bg-background px-6 py-5">
      <View class="gap-1.5">
        <Text class="text-[13px] font-semibold text-foreground">
          {`版本 ${version()} · 构建 ${build()}`}
        </Text>
        <Text class="text-[12px] text-ink-2">技术栈: Rust + NSH (TSX) · SQLite · serde</Text>
        <Text class="text-[12px] text-ink-2">架构: 启动器 + 插件系统 + 平台抽象 + 主题系统</Text>
      </View>

      <View class="border-t border-border" />

      <View class="flex-row items-center gap-4">
        <TextButton
          label="开源许可"
          tone="muted"
          onPress={() => model.openLink("https://opensource.org/license/mit", "许可页")}
        />
        <TextButton label="反馈问题" tone="muted" onPress={() => model.openLink("https://github.com", "反馈页")} />
        <TextButton label="查看文档" tone="muted" onPress={() => model.openLink("https://www.nsh.run", "文档")} />
        <View class="flex-1" />
        <TextButton label="复制版本信息" tone="muted" onPress={model.copyInfo} />
        <TextButton label="复制诊断 JSON" tone="muted" onPress={model.copyDiagnostics} />
      </View>

      <View class="flex-row items-center gap-3">
        <View class="rounded-(--radius-control) bg-primary px-4 py-2" onPress={model.check}>
          <Text class="text-[12px] font-medium text-primary-foreground">
            {model.checking() ? "检查中…" : "检查更新"}
          </Text>
        </View>
        <Text class="text-[11px] text-ink-3">{model.update() || "已是最新版本"}</Text>
      </View>

      <View class="flex-1" />
      <Text class="text-[10.5px] text-ink-3" style={{ numberOfLines: 1 }}>
        {model.notice()}
      </Text>
    </View>
  );
}
