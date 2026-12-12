// 系统设置的展示文案：权限 / 能力检测状态 → 用户可读文本。
/** 检测状态 → 用户可读文案。 */
export function checkLabel(value: string): string {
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
