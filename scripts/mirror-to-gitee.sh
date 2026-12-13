#!/usr/bin/env bash
# 手动把当前仓库的全部分支与标签镜像到 Gitee。
# 用法：
#   GITEE_USER=<用户名> GITEE_TOKEN=<私人令牌> GITEE_REPO=<owner/repo> scripts/mirror-to-gitee.sh
set -euo pipefail

: "${GITEE_USER:?请设置 GITEE_USER}"
: "${GITEE_TOKEN:?请设置 GITEE_TOKEN}"
: "${GITEE_REPO:?请设置 GITEE_REPO，例如 fwfx1234/qingqi}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

git fetch origin --prune --tags

REMOTE="https://${GITEE_USER}:${GITEE_TOKEN}@gitee.com/${GITEE_REPO}.git"
git remote remove gitee 2>/dev/null || true
git remote add gitee "$REMOTE"
trap 'git remote remove gitee 2>/dev/null || true' EXIT

# 镜像语义：强制覆盖 Gitee 上的同名分支/标签，但不删除 Gitee 上独有的分支。
git push --force gitee "refs/heads/*:refs/heads/*" "refs/tags/*:refs/tags/*"
