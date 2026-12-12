// 系统检测分类：剪贴板 / 通知 / 文件 / 进程四项能力与隐私设置入口。
import { Text, View } from "nsh";
import { run } from "process";
import { SectionTitle, SettingRow, TextButton } from "../../ui/Controls";
import { checkLabel } from "./format";
import type { SettingsModel } from "./types";

/** 权限与能力检测。 */
export function SystemCheckSection(props: { model: SettingsModel }) {
  const model = props.model;
  return (
    <View class="gap-1">
      <SectionTitle title="权限与能力" hint="启动器、剪贴板、进程与文件访问的当前状态" />
      <SettingRow label="剪贴板访问" hint="读取系统剪贴板所需">
        <Text
          class="text-[11px]"
          classList={{ "text-success": model.clipboardCheck() === "ok", "text-destructive": model.clipboardCheck() === "fail" }}
        >
          {checkLabel(model.clipboardCheck())}
        </Text>
      </SettingRow>
      <SettingRow label="通知权限" hint="下载完成、定时提醒会用到">
        <Text class="text-[11px] text-ink-2">{checkLabel(model.notifyCheck())}</Text>
        <TextButton
          label="去授权"
          tone="muted"
          onPress={() => run("open", ["x-apple.systempreferences:com.apple.preference.notifications"]).catch(() => {})}
        />
      </SettingRow>
      <SettingRow label="文件访问" hint="读写配置、日志与下载目录">
        <Text
          class="text-[11px]"
          classList={{ "text-success": model.fileCheck() === "ok", "text-destructive": model.fileCheck() === "fail" }}
        >
          {checkLabel(model.fileCheck())}
        </Text>
      </SettingRow>
      <SettingRow label="进程执行" hint="快速启动与 SSH 依赖">
        <Text
          class="text-[11px]"
          classList={{ "text-success": model.execCheck() === "ok", "text-destructive": model.execCheck() === "fail" }}
        >
          {checkLabel(model.execCheck())}
        </Text>
      </SettingRow>
      <SettingRow label="辅助功能 / 屏幕录制" hint="系统没有提供查询接口，需要时请到系统设置确认" last>
        <TextButton
          label="打开隐私设置"
          tone="muted"
          onPress={() => run("open", ["x-apple.systempreferences:com.apple.preference.security?Privacy"]).catch(() => {})}
        />
      </SettingRow>
    </View>
  );
}
