#!/usr/bin/env bash
# 弹层 / 组件铁律守卫（docs/conventions.md §7.5、§7.6）。
#
# 默认只检查 `git diff -U0 HEAD` 的**新增行**（CI 用，零误报）；
# `--all` 扫描全仓（本地自查用）。
#
# 用法：
#   scripts/check-ui-rules.sh            # 检查相对 UI_RULES_BASE（默认 HEAD）的新增行
#   scripts/check-ui-rules.sh --all      # 检查全仓
#
# 退出码：0 通过，1 有违规。

set -uo pipefail

cd "$(dirname "$0")/.." || exit 1

MODE="${1:-diff}"
BASE="${UI_RULES_BASE:-HEAD}"

# 规则表：正则@@说明@@允许的路径前缀（逗号分隔，空 = 全仓生效）
# 用 @@ 当分隔符：正则里经常有 | 和 ( )，用 | 会截断。
#
# 只收「高信号、零歧义」的规则：能靠一行 diff 判定的死规范。
# "手写遮罩"这类要看上下文的，交给 code review（§7.5 表格）。
RULES=(
  '(^|[^A-Za-z0-9_])deferred\(@@[§7.5] deferred() 只允许 layer/host.rs 与 toast.rs@@crates/qingqi-ui/src/layer/host.rs,crates/qingqi-ui/src/layer/toast.rs'
  '\.context_menu\(@@[§7.5] ContextMenuExt 已删除：右键菜单改用 Menu + 视图状态@@'
  'WindowExt@@[§7.5] WindowExt 已删除：通知用 push_notification(window, cx, Toast::…)@@'
  'window\.push_notification\(@@[§7.5] 通知改用 push_notification(window, cx, Toast::…)@@'
  'use qingqi_ui::layer::(context_menu|notification|dialog)::@@[§7.5] 旧弹层模块已删除，改用 qingqi_ui::layer::{Menu,Modal,Sheet,Popover,Toast}@@'
  'use qingqi_ui::components::widgets::DropdownMenu@@[§7.6] DropdownMenu 已删除，下拉改用 Menu@@'
  '\.dropdown_menu\(@@[§7.6] Button::dropdown_menu 已删除，改用 Menu::at / anchor_to@@'
  'PopupMenuItem@@[§7.5] PopupMenuItem 已删除，改用 MenuItem@@'
)

# 把「候选行」统一成 `文件:行号:源码` 写进临时文件，规则循环只 grep 这一个文件。
SNAPSHOT="$(mktemp -t qingqi-ui-rules.XXXXXX)"
trap 'rm -f "$SNAPSHOT"' EXIT

if [ "$MODE" = "--all" ]; then
  find crates -name '*.rs' -print0 2>/dev/null |
    xargs -0 grep -nH '' 2>/dev/null > "$SNAPSHOT"
else
  # 逐行解析 diff，只保留新增行（`+` 开头，排除 `+++`）并跟踪行号。
  git diff -U0 "$BASE" -- 'crates/**/*.rs' 2>/dev/null | awk '
    /^\+\+\+ b\// { file = substr($0, 7); next }
    /^@@/ {
      plus = $0; sub(/^[^+]*\+/, "", plus); sub(/[ ,].*$/, "", plus);
      line = plus + 0; next
    }
    /^\+/ { print file ":" line ":" substr($0, 2); line++ }
  ' > "$SNAPSHOT"

  # 未跟踪的新文件整体都算新增。
  while IFS= read -r newfile; do
    [ -f "$newfile" ] || continue
    grep -nH '' "$newfile" 2>/dev/null >> "$SNAPSHOT"
  done < <(git ls-files --others --exclude-standard -- 'crates/**/*.rs' 2>/dev/null)
fi

violations=0

for rule in "${RULES[@]}"; do
  pattern="${rule%%@@*}"
  rest="${rule#*@@}"
  message="${rest%%@@*}"
  allow="${rest#*@@}"

  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    file="${hit%%:*}"

    if [ -n "$allow" ]; then
      skip=0
      IFS=',' read -ra prefixes <<< "$allow"
      for prefix in "${prefixes[@]}"; do
        if [[ "$file" == "$prefix"* ]]; then skip=1; break; fi
      done
      [ "$skip" -eq 1 ] && continue
    fi

    body="${hit#*:}"
    lineno="${body%%:*}"
    text="${body#*:}"
    trimmed="$(printf '%s' "$text" | sed 's/^[[:space:]]*//')"
    # 纯注释行不算违规（文档/注释里提到禁用 API 属正常）。
    case "$trimmed" in
      //*) continue ;;
      \**|/\**) continue ;;
    esac

    echo "✗ $file:$lineno: $trimmed"
    echo "  $message"
    violations=$((violations + 1))
  done < <(grep -E "$pattern" "$SNAPSHOT" 2>/dev/null)
done

if [ "$violations" -eq 0 ]; then
  echo "✓ 弹层 / 组件规则检查通过 (mode=${MODE})"
  exit 0
fi

echo ""
echo "共 $violations 处违规。规则见 docs/conventions.md §7.5 / §7.6。"
exit 1
