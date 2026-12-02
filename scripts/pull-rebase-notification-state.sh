#!/usr/bin/env bash
set -euo pipefail

LEDGER='data/notification-state.json'

if [ -z "${PUBLISH_BASIS_SHA:-}" ]; then
  echo 'Missing PUBLISH_BASIS_SHA; refusing to rebase generated production output without a recorded code basis.' >&2
  exit 1
fi

git fetch origin main
node scripts/publish-basis-guard.mjs "$PUBLISH_BASIS_SHA" origin/main

if git rebase origin/main; then
  exit 0
fi

mapfile -t conflicts < <(git diff --name-only --diff-filter=U)
if [ "${#conflicts[@]}" -ne 1 ] || [ "${conflicts[0]}" != "$LEDGER" ]; then
  echo 'Rebase failed with unexpected conflicts; refusing automatic resolution.' >&2
  printf 'Conflicts: %s\n' "${conflicts[*]:-none}" >&2
  exit 1
fi

echo 'Rebase raced on notification ledger only; merging both ledgers semantically.'
git show ":2:${LEDGER}" > /tmp/notification-state-upstream.json
git show ":3:${LEDGER}" > /tmp/notification-state-local.json
node scripts/notification-state-merge.mjs \
  /tmp/notification-state-upstream.json \
  /tmp/notification-state-local.json \
  "$LEDGER"
git add "$LEDGER"
GIT_EDITOR=true git rebase --continue
