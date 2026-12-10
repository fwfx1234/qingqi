// 系统设置：八个分类全部接真实能力（登录项、主题、快捷键、插件、索引、目录、权限、诊断）。
// 配置统一存在 qingqi.prefs.v1；任何窗口改动后所有窗口立即生效。
import {
  Clipboard,
  Notifications,
  Scroll,
  Storage,
  Text,
  View,
  colorScheme,
  effect,
  signal,
} from "nsh";
import { Application } from "nsh/desktop";
import { Button, Input } from "nsh/base";
import * as fsp from "fs/promises";
import { homedir } from "os";
import process, { run } from "process";
import { isBuiltin, pluginList } from "../core/registry";
import { openPluginWindow } from "../core/runtime";
import { paths } from "../core/paths";
import { shortcutStatus } from "../core/shortcuts";
import {
  DEFAULT_PREFS,
  formatShortcut,
  isPluginEnabled,
  patchPrefs,
  prefs,
  setPluginEnabled,
} from "../core/prefs";
import { SectionTitle, Segmented, SettingRow, StatusBar, TextButton, Toggle } from "../ui/Controls";
import { control } from "../ui/theme";

const CATS = ["通用", "主题与外观", "快捷键", "插件管理", "应用索引", "数据目录", "系统检测", "开发诊断"];

function expand(path: string): string {
  return path.startsWith("~") ? `${homedir()}${path.slice(1)}` : path;
}

function checkLabel(value: string): string {
  return value === "granted"
    ? "已授权"
    : value === "denied"
      ? "未授权"
      : value === "unavailable"
        ? "当前环境不可用"
        : value === "ok"
          ? "已授权"
          : value === "fail"
            ? "失败"
            : "检查中…";
}

export function SystemSettings() {
  const cat = signal("通用");
  const query = signal("");
  const notice = signal("");
  const autoStart = signal(prefs().autoStart);
  const clipboardCheck = signal("checking");
  const notifyCheck = signal("checking");
  const fileCheck = signal("checking");
  const execCheck = signal("checking");
  const apps = signal<{ count: number; at: number }>({ count: 0, at: 0 });
  const storageKeys = signal(0);
  const confirmReset = signal(false);

  const scanApps = () => {
    const dirs = ["/Applications", `${homedir()}/Applications`];
    Promise.all(dirs.map((dir) => fsp.readdir(dir).catch(() => [] as string[]))).then(([a, b]) => {
      const names = [...a, ...b].filter((name) => /\.app$/i.test(name));
      apps.set({ count: new Set(names.map((name) => name.replace(/\.app$/i, ""))).size, at: Date.now() });
    });
  };

  effect(() => {
    Application.launchAtLogin().then(
      (value) => {
        autoStart.set(value);
        patchPrefs({ autoStart: value });
      },
      () => autoStart.set(prefs().autoStart)
    );
    Clipboard.hasText().then(
      () => clipboardCheck.set("ok"),
      () => clipboardCheck.set("fail")
    );
    Notifications.permission().then(
      (value) => notifyCheck.set(value),
      () => notifyCheck.set("unavailable")
    );
    const root = paths.root;
    fsp.exists(root).then(
      (value) => fileCheck.set(value ? "ok" : "fail"),
      () => fileCheck.set("fail")
    );
    run("/usr/bin/true").then(
      () => execCheck.set("ok"),
      () => execCheck.set("fail")
    );
    Storage.keys().then((keys) => storageKeys.set(keys.length), () => {});
    scanApps();
  });

  const setAutoStart = async (next: boolean) => {
    try {
      await Application.setLaunchAtLogin(next);
      const actual = await Application.launchAtLogin();
      autoStart.set(actual);
      patchPrefs({ autoStart: actual });
      notice.set(actual ? "已加入登录项" : "已移出登录项");
    } catch {
      notice.set("当前构建无法修改登录项（开发运行时不支持）");
      autoStart.set(prefs().autoStart);
    }
  };

  const testShortcut = (value: string): boolean =>
    /^(mod|cmd|meta|super|win|ctrl|control|alt|shift)(\+(mod|cmd|meta|super|win|ctrl|control|alt|shift))*\+[a-z0-9,\-\/=.\[\];'` ]+$/.test(
      value.trim().toLowerCase()
    );

  const updateShortcut = (which: "launcherKey" | "clipboardKey", value: string) => {
    const normalized = value.trim().toLowerCase();
    if (!testShortcut(normalized)) {
      notice.set("快捷键格式应为 alt+space、mod+shift+k 这样");
      return;
    }
    patchPrefs(which === "launcherKey" ? { launcherKey: normalized } : { clipboardKey: normalized });
    notice.set("快捷键已保存，立即生效");
  };

  const resetShortcuts = () => {
    patchPrefs({ launcherKey: DEFAULT_PREFS.launcherKey, clipboardKey: DEFAULT_PREFS.clipboardKey });
    notice.set("快捷键已恢复默认");
  };

  const resetAll = () => {
    prefs.set({ ...DEFAULT_PREFS });
    patchPrefs(DEFAULT_PREFS);
    confirmReset.set(false);
    notice.set("已恢复默认设置");
  };

  const openPath = (path: string) => {
    if (!path) {
      notice.set("当前环境没有这个目录");
      return;
    }
    run("open", [expand(path)]).catch(() => notice.set("无法打开目录"));
  };

  const enabledCount = () => pluginList().filter((p) => isPluginEnabled(p.id)).length;

  return (
    <View class="flex-1 flex-col bg-background">
      <View class="flex-1 flex-row bg-background">
        <View class="w-[22%] flex-col border-r border-border">
          <View class="px-3 py-3">
            <Input
              value={query()}
              onChange={({ value }) => query.set(value)}
              placeholder="搜索设置"
              class="w-full rounded-(--radius-control) border border-input bg-card px-2 py-1.5 text-[11px] text-foreground"
            />
          </View>
          <Scroll class="flex-1 px-2">
            <Each of={CATS.filter((c) => !query() || c.includes(query()))} key={(c) => c}>
              {(c) => (
                <View
                  testID={`nav-${c()}`}
                  class="mb-0.5 rounded-(--radius-control) px-3 py-2"
                  classList={{
                    "bg-accent": cat() === c(),
                    "bg-transparent": cat() !== c(),
                  }}
                  onPress={() => cat.set(c())}
                >
                  <Text
                    class="text-[11px]"
                    classList={{
                      "font-semibold text-primary": cat() === c(),
                      "text-ink-2": cat() !== c(),
                    }}
                  >
                    {c()}
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </View>

        <Scroll class="flex-1 px-6 py-4">
          <If when={cat() === "通用"}>
            <View class="gap-1">
              <SectionTitle title="通用" hint="改动立即写入系统与本机配置" />
              <SettingRow label="开机自启动" hint="登录 macOS 后自动启动青柒">
                <Toggle checked={autoStart()} label="开机自启动" onChange={setAutoStart} />
              </SettingRow>
              <SettingRow label="关闭启动器时保留插件窗口">
                <Toggle
                  checked={prefs().keepPluginWindows}
                  label="保留插件窗口"
                  onChange={(next) => patchPrefs({ keepPluginWindows: next })}
                />
              </SettingRow>
              <SettingRow label="主窗口关闭时" hint="点红色交通灯或按 ⌘W 时的行为">
                <Segmented
                  value={prefs().closeBehavior}
                  options={[
                    { value: "最小化到托盘", label: "最小化到托盘" },
                    { value: "保持运行", label: "保持运行" },
                    { value: "退出应用", label: "退出应用" },
                  ]}
                  onChange={(value) => patchPrefs({ closeBehavior: value })}
                />
              </SettingRow>

              <SectionTitle title="主题与外观" />
              <SettingRow label="主题模式">
                <Segmented
                  value={prefs().themeMode}
                  options={[
                    { value: "system", label: "跟随系统" },
                    { value: "light", label: "浅色" },
                    { value: "dark", label: "深色" },
                  ]}
                  onChange={(value) => patchPrefs({ themeMode: value })}
                />
              </SettingRow>
              <SettingRow label="主题配色" hint={`当前系统外观：${colorScheme() === "dark" ? "深色" : "浅色"} · 切换后立即生效，无需重启`} last>
                <Text class="text-[11px] text-ink-3">静默仪器</Text>
              </SettingRow>

              <SectionTitle title="快捷键" />
              <SettingRow label="打开启动器">
                <Input
                  value={prefs().launcherKey}
                  onChange={({ value }) => patchPrefs({ launcherKey: value })}
                  onBlur={() => updateShortcut("launcherKey", prefs().launcherKey)}
                  class="w-52 rounded-(--radius-control) border border-primary bg-card px-3 py-1.5 text-[11px] text-foreground"
                />
              </SettingRow>
              <SettingRow label="剪贴板历史" hint="Alt + V 被腾讯会议占用，当前未生效">
                <Input
                  value={prefs().clipboardKey}
                  onChange={({ value }) => patchPrefs({ clipboardKey: value })}
                  onBlur={() => updateShortcut("clipboardKey", prefs().clipboardKey)}
                  class="w-52 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11px] text-foreground"
                />
              </SettingRow>
              <View class="flex-row items-center justify-end pt-1">
                <TextButton label="恢复默认" onPress={resetShortcuts} />
              </View>
            </View>
          </If>

          <If when={cat() === "主题与外观"}>
            <View class="gap-1">
              <SectionTitle title="外观" hint={`当前系统外观：${colorScheme() === "dark" ? "深色" : "浅色"}`} />
              <SettingRow label="主题模式" hint="跟随系统会在系统切换外观时自动变化">
                <Segmented
                  value={prefs().themeMode}
                  options={[
                    { value: "system", label: "跟随系统" },
                    { value: "light", label: "浅色" },
                    { value: "dark", label: "深色" },
                  ]}
                  onChange={(value) => patchPrefs({ themeMode: value })}
                />
              </SettingRow>
              <SettingRow label="主题配色" hint="静默仪器：青瓷主色 + 暖纸背景" last>
                <Text class="text-[11px] text-ink-3">青瓷 #3E7C74 · 暖纸 #F8F6F2</Text>
              </SettingRow>
            </View>
          </If>

          <If when={cat() === "快捷键"}>
            <View class="gap-1">
              <SectionTitle title="全局快捷键" hint="格式：alt+space、mod+shift+k；保存后立即注册" />
              <SettingRow label="打开启动器" hint="在任何应用前台都能唤起">
                <Input
                  value={prefs().launcherKey}
                  onChange={({ value }) => patchPrefs({ launcherKey: value })}
                  onBlur={() => updateShortcut("launcherKey", prefs().launcherKey)}
                  class="w-52 rounded-(--radius-control) border border-primary bg-card px-3 py-1.5 text-[11px] text-foreground"
                />
              </SettingRow>
              <SettingRow label="剪贴板历史" hint="打开剪贴板窗口并聚焦">
                <Input
                  value={prefs().clipboardKey}
                  onChange={({ value }) => patchPrefs({ clipboardKey: value })}
                  onBlur={() => updateShortcut("clipboardKey", prefs().clipboardKey)}
                  class="w-52 rounded-(--radius-control) border border-input bg-card px-3 py-1.5 text-[11px] text-foreground"
                />
              </SettingRow>
              <SettingRow label="当前显示" last>
                <Text class="text-[11px] text-ink-3">
                  {formatShortcut(prefs().launcherKey)} · {formatShortcut(prefs().clipboardKey)}
                </Text>
              </SettingRow>
              <TextButton label="恢复默认快捷键" onPress={resetShortcuts} />
            </View>
          </If>

          <If when={cat() === "插件管理"}>
            <View class="gap-1">
              <SectionTitle
                title="插件"
                hint={`已安装 ${pluginList().length} · 启用 ${enabledCount()} · 停用 ${pluginList().length - enabledCount()}`}
                right={<TextButton label="打开插件目录" tone="muted" onPress={() => openPath(paths.plugins)} />}
              />
              <Each of={pluginList()} key={(p) => p.id}>
                {(p) => (
                  <SettingRow
                    label={p().name}
                    hint={`${p().builtin ? "核心插件" : "扩展插件"} · ${p().kind === "window" ? "独立窗口" : "内联"} · ${p().hint}`}
                  >
                    <Text
                      class="text-[10px]"
                      classList={{ "text-ink-3": isPluginEnabled(p().id), "text-destructive": !isPluginEnabled(p().id) }}
                    >
                      {isPluginEnabled(p().id) ? "已启用" : "已停用"}
                    </Text>
                    <Toggle
                      checked={isPluginEnabled(p().id)}
                      label={`启用 ${p().name}`}
                      onChange={(next) => {
                        setPluginEnabled(p().id, next);
                        notice.set(`${p().name}${next ? "已启用" : "已停用"}`);
                      }}
                    />
                    <TextButton
                      label="打开"
                      tone="muted"
                      onPress={() => openPluginWindow(p().id)}
                    />
                  </SettingRow>
                )}
              </Each>
            </View>
          </If>

          <If when={cat() === "应用索引"}>
            <View class="gap-1">
              <SectionTitle title="应用索引" hint="启动器会搜索这里找到的 .app" />
              <SettingRow label="已索引应用" hint={`上次扫描 ${apps().at ? new Date(apps().at).toLocaleString("zh-CN", { hour12: false }) : "—"}`}>
                <Text class="text-[12px] font-semibold text-foreground">{apps().count} 个</Text>
              </SettingRow>
              <SettingRow label="扫描范围" hint="/Applications 与 ~/Applications" last>
                <Text class="text-[11px] text-ink-3">仅读取文件名，不读取应用内容</Text>
              </SettingRow>
              <View class="flex-row items-center gap-4 pt-2">
                <Button onPress={scanApps} class={control.button}>
                  <Text class="text-primary-foreground">重建索引</Text>
                </Button>
                <TextButton label="清除缓存" tone="muted" onPress={() => { apps.set({ count: 0, at: 0 }); notice.set("已清除索引缓存"); }} />
              </View>
            </View>
          </If>

          <If when={cat() === "数据目录"}>
            <View class="gap-1">
              <SectionTitle title="数据目录" hint="本机路径；按钮会用 Finder / 资源管理器打开" />
              <SettingRow label="配置" hint={paths.root}>
                <TextButton label="打开" tone="muted" onPress={() => openPath(paths.root)} />
              </SettingRow>
              <SettingRow label="日志" hint={process.logFile ?? "（日志写入系统控制台）"}>
                <TextButton label="打开" tone="muted" onPress={() => openPath(process.logFile ?? "")} />
              </SettingRow>
              <SettingRow label="剪贴板图片" hint={paths.clipboard}>
                <TextButton label="打开" tone="muted" onPress={() => openPath(paths.clipboard)} />
              </SettingRow>
              <SettingRow label="本地键值条目" hint="NSH Storage，上限 5 MB" last>
                <Text class="text-[11px] text-ink-3">{storageKeys()} 项</Text>
              </SettingRow>
              <View class="flex-row items-center gap-4 pt-2">
                <Button
                  onPress={async () => {
                    const dir = paths.root;
                    try {
                      await fsp.mkdir(dir, { recursive: true });
                      await fsp.writeFile(`${dir}/qingqi-config.json`, JSON.stringify(prefs(), null, 2));
                      notice.set("已导出 qingqi-config.json");
                    } catch (error) {
                      notice.set(`导出失败：${String(error)}`);
                    }
                  }}
                  class={control.button}
                >
                  <Text class="text-primary-foreground">导出配置</Text>
                </Button>
                <TextButton label="复制路径" tone="muted" onPress={async () => { await Clipboard.writeText(paths.root); notice.set("已复制数据目录"); }} />
              </View>
            </View>
          </If>

          <If when={cat() === "系统检测"}>
            <View class="gap-1">
              <SectionTitle title="权限与能力" hint="启动器、剪贴板、进程与文件访问的当前状态" />
              <SettingRow label="剪贴板访问" hint="读取系统剪贴板所需">
                <Text
                  class="text-[11px]"
                  classList={{ "text-success": clipboardCheck() === "ok", "text-destructive": clipboardCheck() === "fail" }}
                >
                  {checkLabel(clipboardCheck())}
                </Text>
              </SettingRow>
              <SettingRow label="通知权限" hint="下载完成、定时提醒会用到">
                <Text class="text-[11px] text-ink-2">{checkLabel(notifyCheck())}</Text>
                <TextButton
                  label="去授权"
                  tone="muted"
                  onPress={() => run("open", ["x-apple.systempreferences:com.apple.preference.notifications"]).catch(() => {})}
                />
              </SettingRow>
              <SettingRow label="文件访问" hint="读写配置、日志与下载目录">
                <Text
                  class="text-[11px]"
                  classList={{ "text-success": fileCheck() === "ok", "text-destructive": fileCheck() === "fail" }}
                >
                  {checkLabel(fileCheck())}
                </Text>
              </SettingRow>
              <SettingRow label="进程执行" hint="快速启动与 SSH 依赖">
                <Text
                  class="text-[11px]"
                  classList={{ "text-success": execCheck() === "ok", "text-destructive": execCheck() === "fail" }}
                >
                  {checkLabel(execCheck())}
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
          </If>

          <If when={cat() === "开发诊断"}>
            <View class="gap-1">
              <SectionTitle title="开发诊断" hint="运行状态与可分享的诊断信息" />
              <SettingRow label="插件">
                <Text class="text-[11px] text-ink-2">{pluginList().length} 个 · 启用 {enabledCount()}</Text>
              </SettingRow>
              <SettingRow label="已注册快捷键">
                <Text class="text-[11px] text-ink-2">
                  {shortcutStatus()
                    .map((item) => `${item.action === "launcher" ? "启动器" : "剪贴板"}: ${item.active ? formatShortcut(item.active) : "未注册"}${item.active && item.active !== item.preferred ? "（备选）" : ""}`)
                    .join(" · ") || "注册中…"}
                </Text>
              </SettingRow>
              <SettingRow label="存储">
                <Text class="text-[11px] text-ink-2">{storageKeys()} 项配置</Text>
              </SettingRow>
              <SettingRow label="应用索引" last>
                <Text class="text-[11px] text-ink-2">{apps().count} 个应用</Text>
              </SettingRow>
              <View class="flex-row items-center gap-4 pt-2">
                <Button
                  onPress={async () => {
                    const report = {
                      at: new Date().toISOString(),
                      version: "0.9.2",
                      appearance: colorScheme(),
                      prefs: prefs(),
                      plugins: { total: pluginList().length, enabled: enabledCount() },
                      checks: {
                        clipboard: clipboardCheck(),
                        notifications: notifyCheck(),
                        files: fileCheck(),
                        process: execCheck(),
                      },
                    };
                    await Clipboard.writeText(JSON.stringify(report, null, 2));
                    notice.set("诊断信息已复制");
                  }}
                  class={control.button}
                >
                  <Text class="text-primary-foreground">复制诊断信息</Text>
                </Button>
                <TextButton label="打开日志" tone="muted" onPress={() => openPath(process.logFile ?? "")} />
                <TextButton label="重新检测" tone="muted" onPress={() => {
                  clipboardCheck.set("checking");
                  notifyCheck.set("checking");
                  fileCheck.set("checking");
                  execCheck.set("checking");
                  Clipboard.hasText().then(() => clipboardCheck.set("ok"), () => clipboardCheck.set("fail"));
                  Notifications.permission().then((v) => notifyCheck.set(v), () => notifyCheck.set("unavailable"));
                  fsp.exists(paths.root).then((v) => fileCheck.set(v ? "ok" : "fail"), () => fileCheck.set("fail"));
                  run("/usr/bin/true").then(() => execCheck.set("ok"), () => execCheck.set("fail"));
                }} />
              </View>
            </View>
          </If>
        </Scroll>
      </View>

      <StatusBar
        left={`配置已自动保存 · ${pluginList().length} 个插件 · ${enabledCount()} 启用`}
        center={<Text class="text-[11px] text-primary">{notice()}</Text>}
        right={`⌘F 搜索设置 · QINGQI 0.9.2`}
      />
    </View>
  );
}
