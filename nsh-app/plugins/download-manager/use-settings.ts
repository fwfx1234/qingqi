// 下载设置：设置面板开关，以及并发 / 限速 / 目录 / 计划 / 优先级 / 代理 / 请求头
// 在宿主 settings 里的读取与写回。
//
// 设置统一存宿主设置（跟用户走、跨窗口一致），引擎启动任务时读同一份值。
// 这里只管设置本身，不碰任务列表；任务侧通过模型对象读取这些值。
import { effect, signal } from "nsh";
import type { Signal } from "nsh";
import type { Qingqi } from "../../src/sdk/types";

/** 计划任务：到点自动开始，暂停 / 队列跨天延续。 */
export type Schedule = "立即开始" | "夜间 22:00 – 06:00";

/** 新任务的默认优先级。 */
export type Priority = "高" | "普通" | "低";

/**
 * 设置模型：在 `useDownloadManager` 里调用一次。
 * `notice` 由模型创建并共用：设置保存失败要和任务操作反馈落在同一条底部状态栏。
 */
export function useSettings(qingqi: Qingqi, notice: Signal<string>) {
  const settingsOpen = signal(false);
  const concurrency = signal(3);
  const speedLimit = signal(0);
  const targetDir = signal("~/Downloads/qingqi");
  const schedule = signal<Schedule>("立即开始");
  const priority = signal<Priority>("普通");
  const proxy = signal("");
  const headers = signal("");

  /** 读一项设置并写回对应信号。 */
  const readSetting = async <T,>(key: string, apply: (value: T) => void) => {
    const value = await qingqi.settings.get<T>(key).catch(() => null);
    if (value !== null && value !== undefined) apply(value);
  };

  /** 写一项设置；失败只提示，不回滚输入（用户还在打字）。 */
  const writeSetting = async (key: string, value: unknown) => {
    try {
      await qingqi.settings.set(key, value);
    } catch (error) {
      notice.set(`保存设置失败：${(error as Error)?.message ?? String(error)}`);
    }
  };

  // 首次挂载读取一次宿主设置；缺省值保留上面的默认值。
  effect(() => {
    void readSetting<number>("downloadConcurrency", (value) => concurrency.set(value));
    void readSetting<number>("downloadSpeedLimit", (value) => speedLimit.set(value));
    void readSetting<string>("downloadDir", (value) => targetDir.set(value));
    void readSetting<Schedule>("downloadSchedule", (value) => schedule.set(value));
    void readSetting<Priority>("downloadPriority", (value) => priority.set(value));
    void readSetting<string>("downloadProxy", (value) => proxy.set(value));
    void readSetting<string>("downloadHeaders", (value) => headers.set(value));
  });

  // 设置条里的两组分段选择：先改界面，再异步写回宿主。
  const setConcurrency = (value: number) => {
    concurrency.set(value);
    void writeSetting("downloadConcurrency", value);
  };

  const setSpeedLimit = (value: number) => {
    speedLimit.set(value);
    void writeSetting("downloadSpeedLimit", value);
  };

  const setSchedule = (value: Schedule) => {
    schedule.set(value);
    void writeSetting("downloadSchedule", value);
  };

  const setPriority = (value: Priority) => {
    priority.set(value);
    void writeSetting("downloadPriority", value);
  };

  // 输入框失焦才写回：用户还在打字时不打断，也不把半截目录 / 代理写进设置。
  const saveDir = () => void writeSetting("downloadDir", targetDir());
  const saveProxy = () => void writeSetting("downloadProxy", proxy());
  const saveHeaders = () => void writeSetting("downloadHeaders", headers());

  return {
    settingsOpen,
    concurrency,
    speedLimit,
    targetDir,
    schedule,
    priority,
    proxy,
    headers,
    setConcurrency,
    setSpeedLimit,
    setSchedule,
    setPriority,
    saveDir,
    saveProxy,
    saveHeaders,
  };
}

/** 设置模型类型。 */
export type SettingsModel = ReturnType<typeof useSettings>;
