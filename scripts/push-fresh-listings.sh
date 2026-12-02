#!/usr/bin/env bash
set -euo pipefail

SOURCE="${1:-marketplace}"
FILE="data/fresh-listings.json"
case "$SOURCE" in
  vinted)
    DELTA_FILE="data/fresh-delta-vinted.json"
    ;;
  olx)
    DELTA_FILE="data/fresh-delta-olx.json"
    ;;
  *)
    echo "Unsupported Fresh source '${SOURCE}'; expected olx or vinted."
    exit 1
    ;;
esac
NOTIFICATION_STATE="data/notification-state.json"
OLX_SERP_RECALL_STATE="data/olx-serp-recall-state.json"
OLX_SERP_RECALL_AUDIT_JSON="data/olx-serp-recall-audit.json"
OLX_SERP_RECALL_AUDIT_MD="data/olx-serp-recall-audit.md"
OLX_SERP_AGGREGATE_SHADOW_STATE="data/olx-serp-aggregate-shadow.json"
MAX_PUSH_ATTEMPTS="${FRESH_PUSH_MAX_ATTEMPTS:-3}"
NO_CHANGES_STATUS=10

if [ "${GITHUB_ACTIONS:-}" != "true" ]; then
  echo "Fresh feed push skipped outside GitHub Actions."
  exit 0
fi

if [ ! -f "$FILE" ]; then
  echo "Fresh feed does not exist; nothing to publish."
  exit 0
fi

if ! [[ "$MAX_PUSH_ATTEMPTS" =~ ^[1-9][0-9]*$ ]]; then
  echo "FRESH_PUSH_MAX_ATTEMPTS must be a positive integer."
  exit 1
fi

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

if [ "$SOURCE" = "vinted" ]; then
  export PUBLISH_BASIS_SHA="${PUBLISH_BASIS_SHA:-$(git rev-parse HEAD)}"
  export PUBLISH_BASIS_PROFILE="${PUBLISH_BASIS_PROFILE:-vinted-fresh}"
fi

commit_feed_if_changed() {
  # This function has an explicit status contract because callers inspect its
  # result. Do not rely on `set -e` here: functions used by `if` suppress the
  # errexit behavior that previously converted publisher failures into unchanged.
  # 0 = publication commit prepared; 10 = legitimate no staged changes;
  # any other non-zero status = a real preparation error.
  if ! node scripts/publish-fresh-delta.mjs "$SOURCE"; then
    echo "Fresh ${SOURCE} delta generation failed; refusing publication."
    return 20
  fi
  if [ ! -f "$DELTA_FILE" ]; then
    echo "Fresh ${SOURCE} delta was not produced at ${DELTA_FILE}; refusing publication."
    return 21
  fi

  # Shadow-only projection happens after Fresh selection/notification logic and
  # immediately before publication, so PLAN metadata cannot influence discovery,
  # ranking, eligibility or alert decisions. Invalid/missing PLAN config strips
  # stale huntTarget fields and marks projection disabled instead of failing Fresh.
  if ! node scripts/hunt-target-projection.mjs "$FILE"; then
    echo "Fresh ${SOURCE} hunt-target projection failed; refusing publication."
    return 22
  fi

  if ! git add "$FILE" "$DELTA_FILE"; then
    echo "Fresh ${SOURCE} failed to stage retained feed and source delta."
    return 23
  fi
  if [ -f "$NOTIFICATION_STATE" ]; then
    if ! git add "$NOTIFICATION_STATE"; then
      echo "Fresh ${SOURCE} failed to stage ${NOTIFICATION_STATE}."
      return 24
    fi
  fi
  if [ "$SOURCE" = "olx" ]; then
    if [ -f "$OLX_SERP_RECALL_STATE" ]; then
      if ! git add "$OLX_SERP_RECALL_STATE"; then
        echo "Fresh ${SOURCE} failed to stage ${OLX_SERP_RECALL_STATE}."
        return 24
      fi
    fi
    if [ -f "$OLX_SERP_RECALL_AUDIT_JSON" ]; then
      if ! git add "$OLX_SERP_RECALL_AUDIT_JSON"; then
        echo "Fresh ${SOURCE} failed to stage ${OLX_SERP_RECALL_AUDIT_JSON}."
        return 24
      fi
    fi
    if [ -f "$OLX_SERP_RECALL_AUDIT_MD" ]; then
      if ! git add "$OLX_SERP_RECALL_AUDIT_MD"; then
        echo "Fresh ${SOURCE} failed to stage ${OLX_SERP_RECALL_AUDIT_MD}."
        return 24
      fi
    fi
    if [ -f "$OLX_SERP_AGGREGATE_SHADOW_STATE" ]; then
      if ! git add "$OLX_SERP_AGGREGATE_SHADOW_STATE"; then
        echo "Fresh ${SOURCE} failed to stage ${OLX_SERP_AGGREGATE_SHADOW_STATE}."
        return 24
      fi
    fi
  fi

  if git diff --cached --quiet; then
    return "$NO_CHANGES_STATUS"
  else
    local diff_status=$?
    if [ "$diff_status" -ne 1 ]; then
      echo "Fresh ${SOURCE} failed to inspect staged publication changes."
      return 25
    fi
  fi

  if ! git commit -m "Publish fresh ${SOURCE} listings"; then
    echo "Fresh ${SOURCE} failed to create the publication commit."
    return 26
  fi
  return 0
}

run_commit_feed_if_changed() {
  local status
  if commit_feed_if_changed; then
    status=0
  else
    status=$?
  fi
  return "$status"
}

validate_publish_basis_if_configured() {
  local basis_sha="${PUBLISH_BASIS_SHA:-}"
  local profile="${PUBLISH_BASIS_PROFILE:-}"

  if [ -z "$basis_sha" ] && [ -z "$profile" ]; then
    return 0
  fi
  if [ -z "$basis_sha" ] || [ -z "$profile" ]; then
    echo "Fresh ${SOURCE} publication basis must provide both PUBLISH_BASIS_SHA and PUBLISH_BASIS_PROFILE."
    return 1
  fi

  PUBLISH_BASIS_PROFILE="$profile" node scripts/publish-basis-guard.mjs "$basis_sha" origin/main
}

if run_commit_feed_if_changed; then
  commit_status=0
else
  commit_status=$?
fi

if [ "$commit_status" -eq "$NO_CHANGES_STATUS" ]; then
  echo "Fresh ${SOURCE} feed, source delta, notification ledger and source-specific observability outputs unchanged."
  exit 0
fi
if [ "$commit_status" -ne 0 ]; then
  echo "Fresh ${SOURCE} publication preparation failed with status ${commit_status}."
  exit "$commit_status"
fi

for attempt in $(seq 1 "$MAX_PUSH_ATTEMPTS"); do
  if git push origin HEAD:main; then
    echo "Fresh ${SOURCE} feed published immediately on attempt ${attempt}."
    exit 0
  fi

  if [ "$attempt" -ge "$MAX_PUSH_ATTEMPTS" ]; then
    echo "Fresh ${SOURCE} feed failed to publish after ${MAX_PUSH_ATTEMPTS} attempts."
    exit 1
  fi

  echo "Fresh ${SOURCE} push raced with main; rebasing before retry $((attempt + 1))/${MAX_PUSH_ATTEMPTS}."
  git fetch origin main
  validate_publish_basis_if_configured

  if git rebase origin/main; then
    continue
  fi

  echo "Fresh ${SOURCE} rebase conflicted; regenerating the source-specific feed, delta, notification ledger and observability outputs from latest main."
  git rebase --abort || true
  git reset --hard origin/main

  case "$SOURCE" in
    olx)
      node scripts/run-olx-fresh.mjs
      ;;
    vinted)
      if [ -n "${VINTED_FRESH_CANDIDATES_SNAPSHOT:-}" ] && [ -f "${VINTED_FRESH_CANDIDATES_SNAPSHOT}" ]; then
        cp "${VINTED_FRESH_CANDIDATES_SNAPSHOT}" data/new-candidates.json
        echo "Restored current Vinted discovery snapshot before fresh-feed regeneration."
      fi
      node scripts/publish-fresh-listings.mjs vinted
      ;;
  esac

  if run_commit_feed_if_changed; then
    commit_status=0
  else
    commit_status=$?
  fi

  if [ "$commit_status" -eq "$NO_CHANGES_STATUS" ]; then
    echo "Latest main already contains an equivalent fresh ${SOURCE} feed/source-delta/notification/observability state."
    exit 0
  fi
  if [ "$commit_status" -ne 0 ]; then
    echo "Fresh ${SOURCE} publication regeneration failed with status ${commit_status}."
    exit "$commit_status"
  fi
done
