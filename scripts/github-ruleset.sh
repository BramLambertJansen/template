#!/usr/bin/env bash
# Sets the ruleset `main` on a repo (docs/app-reference.md, "Ruleset and repo settings"), per framework §10 (R-REPO-02, ADR 0093 point 2):
# no delete or force push, PR required without review by a code owner and with zero required approvals,
# an approval lapses on a new push, no resolved review conversations (the merge script checks the review threads, ADR 0120),
# merge and squash, no up-to-date branch required,
# and as mandatory checks exactly `requiredChecks` from .claude/decisions.json (read, not repeated here;
# test/scripts/github-ruleset.test.ts keeps that list equal to .github/workflows/).
# Run by the main session after owner approval, or by the owner, with their `gh` login; running again updates the
# existing ruleset. Never changes the visibility.
# `bypass_actors` is always empty: not even the owner passes a red mandatory check. Who merges a PR with a protected path
# is no longer guarded by GitHub; the merge script of the main session does that on the path table (safety net, no boundary).
# Usage: scripts/github-ruleset.sh <owner>/<repo> [--without-codeql]
set -euo pipefail

usage() {
  echo "Usage: scripts/github-ruleset.sh <owner>/<repo> [--without-codeql]" >&2
  echo "  --without-codeql  only the ruleset without CodeQL; changes neither the workflow nor pr:verify" >&2
  exit 2
}

stop() {
  echo "✗ $1" >&2
  exit 1
}

repo="${1:-}"
[[ "$repo" =~ ^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9._-]+$ ]] || usage
shift
codeql=true
for option in "$@"; do
  # --without-codeql is the English synonym and first becomes the Dutch one (spec english-conversion-expand, D2 and D22);
  # both names count as a repeated flag, which this script already accepts (D23). test/scripts/expand-cli.test.ts keeps
  # the pair equal to bilingual.mjs.
  case "$option" in
    --zonder-codeql|--without-codeql) option=--without-codeql ;;
  esac
  case "$option" in
    --without-codeql) codeql=false ;;
    *) usage ;;
  esac
done
if ! $codeql; then
  echo 'Note: --without-codeql changes only the ruleset, not codeql.yml or the required checks of pr:verify.' >&2
  echo 'This is not a complete CI profile; do not finish the setup without a decided and checked app configuration.' >&2
fi

# The mandatory checks are exactly `requiredChecks` from .claude/decisions.json (ADR 0068 point 1): job names as they appear on a
# PR. Read without jq or node, so that the script needs only bash and gh; an unreadable or empty list stops the script.
register="$(dirname "${BASH_SOURCE[0]}")/../.claude/decisions.json"
[[ -r "$register" ]] || stop "$register is not readable; without requiredChecks no ruleset."
# Line endings stay: a line ending inside a name then falls outside the allowed characters and stops the script.
content=$(<"$register")
list_pattern='"requiredChecks"[[:space:]]*:[[:space:]]*\[([^]]*)\]'
name_pattern='"([^"]*)"(.*)'
[[ "$content" =~ $list_pattern ]] || stop "requiredChecks is missing in $register."
rest="${BASH_REMATCH[1]}"
checks=()
while [[ "$rest" =~ $name_pattern ]]; do
  name="${BASH_REMATCH[1]}"
  rest="${BASH_REMATCH[2]}"
  # Only characters that occur in a check name: the name goes into the JSON payload unchanged.
  [[ "$name" =~ ^[A-Za-z0-9\ _:().-]+$ ]] || stop "unexpected check name in requiredChecks: $name"
  if ! $codeql && [[ "$name" == "codeql ("* ]]; then continue; fi
  checks+=("$name")
done
((${#checks[@]} > 0)) || stop "requiredChecks in $register is empty."

# 15368 = GitHub Actions: a status from another source does not count (otherwise it could be forged).
status_checks=""
for check in "${checks[@]}"; do
  status_checks+="${status_checks:+, }{ \"context\": \"$check\", \"integration_id\": 15368 }"
done

payload=$(
  cat <<JSON
{
  "name": "main",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["merge", "squash"]
    } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ $status_checks ]
    } }
  ]
}
JSON
)

# gh error to stderr; rulesets on a private repo without Pro/Team get their own message.
fail() {
  if [[ "$1" == *"Upgrade to GitHub Pro"* ]]; then
    echo "✗ GitHub refuses rulesets on $repo: a private repo needs GitHub Pro or Team." >&2
    echo "  → the owner chooses: Pro, an organisation with Team, or public. This script does not change the visibility." >&2
  else
    printf '✗ gh api failed:\n%s\n' "$1" >&2
  fi
  exit 1
}

id=$(gh api "repos/$repo/rulesets" --jq '.[] | select(.name == "main") | .id' 2>&1) || fail "$id"
[[ "$id" =~ ^[0-9]*$ ]] || fail "unexpected output when searching for ruleset main: $id"
if [[ -n "$id" ]]; then
  out=$(gh api -X PUT "repos/$repo/rulesets/$id" --input - <<<"$payload" 2>&1) || fail "$out"
  echo "✓ ruleset main updated on $repo (${#checks[@]} required checks)"
else
  out=$(gh api -X POST "repos/$repo/rulesets" --input - <<<"$payload" 2>&1) || fail "$out"
  echo "✓ ruleset main set on $repo (${#checks[@]} required checks)"
fi
