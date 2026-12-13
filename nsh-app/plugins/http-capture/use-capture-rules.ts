// 抓包规则关注点：断点 / 改写 / Mock / 屏蔽 / 弱网。
//
// 规则读写全部走 qingqi.engines.capture；重放在 use-capture-replay。
import { signal } from "nsh";
import type { Signal } from "nsh";
import type { CapturePending, CaptureRule, Qingqi } from "../../src/sdk/types";

/** 规则页签的类型。 */
export type RuleTab = "breakpoint" | "rewrite" | "mock" | "block" | "delay" | "replay";

/** 规则模型：在 `useCapture` 里调用一次。 */
export function useCaptureRules(qingqi: Qingqi, notice: Signal<string>) {
  const rulesOpen = signal(false);
  const ruleTab = signal<RuleTab>("breakpoint");
  const rules = signal<CaptureRule[]>([]);
  const held = signal<CapturePending[]>([]);
  const delayMs = signal(0);
  const draftPattern = signal("");
  const draftMethod = signal("");
  const draftTarget = signal("http://127.0.0.1:3000");
  const draftStatus = signal("200");
  const draftBody = signal('{"code":0}');
  /** 恢复标记：规则只在启动时从 store 灌回引擎一次。 */
  let restored = false;
  const RULES_KEY = "capture.rules.v1";
  const DELAY_KEY = "capture.delay.v1";

  /** 把当前规则与弱网延迟写回插件 store，供下次启动恢复。 */
  const persistRules = async () => {
    await qingqi.store.set(RULES_KEY, rules());
    await qingqi.store.set(DELAY_KEY, delayMs());
  };

  /**
   * 启动时恢复规则与弱网：Rust 引擎的规则只存内存，重启即丢，
   * 这里把 store 里的快照逐条 addRule 灌回，并按原状态启用/停用。
   */
  const restoreRules = async () => {
    if (restored) return;
    restored = true;
    try {
      const saved = await qingqi.store.get<CaptureRule[]>(RULES_KEY);
      if (Array.isArray(saved)) {
        for (const rule of saved) {
          const created = await qingqi.engines.capture.addRule({
            kind: rule.kind,
            pattern: rule.pattern,
            method: rule.method,
            status: rule.status,
            body: rule.body,
            target: rule.target,
          });
          if (!rule.enabled) await qingqi.engines.capture.toggleRule(created.id, false);
        }
      }
      const savedDelay = await qingqi.store.get<number>(DELAY_KEY);
      if (typeof savedDelay === "number" && savedDelay > 0) {
        await qingqi.engines.capture.setDelay(savedDelay);
      }
      rules.set(await qingqi.engines.capture.rules());
      delayMs.set(await qingqi.engines.capture.delay());
    } catch {
      // 恢复失败不阻断插件：规则留空，用户可重新添加。
    }
  };

  /** 轮询时同步挂起队列；规则面板打开时才额外读规则与弱网延迟。 */
  const sync = async () => {
    // 挂起队列每次都要看：断点命中后界面要立刻弹出处置条。
    const waiting = await qingqi.engines.capture.pending();
    held.set(waiting);
    if (!rulesOpen()) return;
    rules.set(await qingqi.engines.capture.rules());
    delayMs.set(await qingqi.engines.capture.delay());
  };

  /** 按类型列出规则，面板每个页签只看自己那一种。 */
  const rulesOf = (kind: string) => rules().filter((rule) => rule.kind === kind);

  /** 打开面板时同步一次规则与弱网延迟。 */
  const openRules = async () => {
    rulesOpen.set(true);
    try {
      rules.set(await qingqi.engines.capture.rules());
      delayMs.set(await qingqi.engines.capture.delay());
    } catch (error) {
      notice.set(`读取规则失败：${String(error)}`);
    }
  };

  const closeRules = () => rulesOpen.set(false);

  /** 新增一条规则；表单字段按类型取用，未用到的留默认值。 */
  const addRule = async (kind: "breakpoint" | "rewrite" | "mock" | "block") => {
    const pattern = draftPattern().trim() || "*";
    try {
      const created = await qingqi.engines.capture.addRule({
        kind,
        pattern,
        method: draftMethod().trim(),
        status: kind === "mock" ? Number(draftStatus()) || 200 : 0,
        body: kind === "mock" ? draftBody() : "",
        target: kind === "rewrite" ? draftTarget().trim() : "",
      });
      rules.set(await qingqi.engines.capture.rules());
      await persistRules();
      notice.set(`已添加规则 #${created.id}：${pattern}`);
    } catch (error) {
      notice.set(`添加规则失败：${String(error)}`);
    }
  };

  /** 清空全部规则（连同被挂起的请求一起放行）。 */
  const clearRules = async () => {
    await qingqi.engines.capture.clearRules();
    rules.set(await qingqi.engines.capture.rules());
    held.set(await qingqi.engines.capture.pending());
    await persistRules();
    notice.set("已清空全部规则");
  };

  const toggleRule = async (rule: CaptureRule) => {
    await qingqi.engines.capture.toggleRule(rule.id, !rule.enabled);
    rules.set(await qingqi.engines.capture.rules());
    await persistRules();
  };

  const removeRule = async (rule: CaptureRule) => {
    await qingqi.engines.capture.removeRule(rule.id);
    rules.set(await qingqi.engines.capture.rules());
    await persistRules();
    notice.set(`已删除规则 #${rule.id}`);
  };

  /** 处置被挂起的请求：放行 / 中断 / 用自定义回包顶替。 */
  const decide = async (item: CapturePending, action: "continue" | "abort" | "mock") => {
    await qingqi.engines.capture.decide(item.id, {
      action,
      status: action === "mock" ? Number(draftStatus()) || 200 : 0,
      body: action === "mock" ? draftBody() : "",
    });
    held.set(await qingqi.engines.capture.pending());
    notice.set(
      action === "continue" ? "已放行该请求" : action === "abort" ? "已中断该请求" : "已用改写回包顶替"
    );
  };

  /** 弱网预设：延迟毫秒，0 表示关闭。 */
  const setDelay = async (ms: number) => {
    await qingqi.engines.capture.setDelay(ms);
    delayMs.set(await qingqi.engines.capture.delay());
    await persistRules();
    notice.set(ms > 0 ? `弱网延迟 ${ms} ms` : "已关闭弱网");
  };

  return {
    restoreRules,
    rulesOpen,
    ruleTab,
    rules,
    held,
    delayMs,
    draftPattern,
    draftMethod,
    draftTarget,
    draftStatus,
    draftBody,
    sync,
    rulesOf,
    openRules,
    closeRules,
    addRule,
    clearRules,
    toggleRule,
    removeRule,
    decide,
    setDelay,
  };
}

/** 规则模型类型。 */
export type CaptureRulesModel = ReturnType<typeof useCaptureRules>;
