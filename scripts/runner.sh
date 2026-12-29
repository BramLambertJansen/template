#!/usr/bin/env bash
# Runs tests and configs written by the agent in the runner container (ADR 0044): limited read-only input, no
# capabilities, only on the internal network test-net with its own fresh test database.
# Usage: scripts/runner.sh db|ui|gen|gen-volgorde [--sta-wijzigingen-toe]   (via pnpm test:db, pnpm ui:check,
# pnpm db:generate and pnpm check:snapshot)
set -euo pipefail
cd "$(dirname "$0")/.."

# Self-defense, before every git call: the caller does not decide which repository, config or objects git uses.
# Away with every GIT_* variable (GIT_DIR, GIT_CONFIG_COUNT/KEY/VALUE, GIT_CONFIG_GLOBAL, ...); no replacement objects
# (git replace), no system config and never a password prompt.
while IFS= read -r name; do unset "$name"; done < <(compgen -e | grep '^GIT_' || true)
export GIT_NO_REPLACE_OBJECTS=1 GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1

# The global git config (core.sshCommand, http.proxy, ...) comes only from the real home of the user, not from a
# HOME or XDG_CONFIG_HOME chosen by the caller. The home comes from the user database (getent, on macOS dscl).
unset XDG_CONFIG_HOME
account_home=""
if command -v getent >/dev/null 2>&1; then
  account_home="$(getent passwd "$(id -u)" | cut -d: -f6 || true)"
elif command -v dscl >/dev/null 2>&1; then
  account_home="$(dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null | sed -n 's/^NFSHomeDirectory: *//p' || true)"
fi
if [[ -z "$account_home" ]]; then
  printf '✗ The home of user %s cannot be read from the user database (getent or dscl).\n' "$(id -u)" >&2
  printf '  → the runner then cannot trust the global git config; use the disposable CI (ADR 0044 point 6).\n' >&2
  exit 1
fi
export HOME="$account_home"

# What the host runs or reads before the container must equal what is already on main (ADR 0044 point 3–4):
# locally the merge-base with the real main at the remote (git ls-remote, like .claude/hooks/laden.mjs), not the
# local ref origin/main that an agent can move; so even a committed change does not run unread on the host. In
# CI (shallow checkout, throwaway runner) HEAD. Only the owner may skip that with --sta-wijzigingen-toe, after
# reading the change.
# 'compose.*.yaml' is quoted: git reads it as a pathspec, bash does not expand it to the files that exist now
# (a removed compose.<x>.yaml would then drop out of the comparison). The hook (rails/hooks/lib/runner-authority.mjs)
# has the same list; test/scripts/runner-host-files.test.ts keeps them equal.
HOST_FILES=(scripts package.json pnpm-workspace.yaml .npmrc .pnpmfile.cjs mise.toml compose.yaml 'compose.*.yaml'
  compose.override.yaml db/test.env db/docker vitest.config.ts playwright.config.ts vite.config.ts)

suite="${1:-}"
# The English word becomes the Dutch one before every comparison, so output and messages stay the same (spec
# english-conversion-expand, D2 and D22); test/scripts/expand-cli.test.ts keeps the pairs equal to bilingual.mjs.
case "$suite" in
  gen-volgorde|gen-order) suite=gen-volgorde ;;
esac
case "$suite" in
  # pgTAP first: those tests run in a rolled-back transaction and expect the fresh database after the migrations.
  # Even after a red pgTAP, runner runs (the integration tests); the suite then fails with an overview (see the loop at the bottom).
  db) services=(test-pgtap runner) ;;
  # early: only the new and changed integration tests (EARLY_TESTS, scripts/kit/early-tests.mjs); pgTAP takes seconds, so whole.
  # Started only by that script, so not in the usage line.
  early) services=(test-pgtap early-runner) ;;
  ui) services=(ui-runner) ;;
  # Output to .runner-output/gen; scripts/db-generate.sh puts it in place.
  # gen-volgorde (scripts/check-snapshot.sh): the same SQL build, with the added migrations in the temporary input dir
  # renamed to a later version (rename_arrival_order below). Only gen-snapshot: scripts/check-snapshot.sh
  # compares only the SQL dump after that build; the first build already checks schema.ts (lesson #812).
  gen) services=(gen-snapshot gen-schema) ;;
  gen-volgorde) services=(gen-snapshot) ;;
  *) echo "Usage: scripts/runner.sh db|ui|gen|gen-volgorde [--sta-wijzigingen-toe]" >&2; exit 2 ;;
esac

unsafe_host_path() {
  printf '✗ Host path is a symlink or not a safe path: %s\n' "$1" >&2
  printf '  → use the disposable CI (ADR 0044 point 6); no agent override.\n' >&2
  exit 1
}

# A safe host path: fixed character set, no . or .. and neither itself nor a directory in it a symlink (like safeRepositoryPath in the
# hook). If a prefix does not exist, there is nothing to check for that path. Runs before the git status check,
# locally and in CI.
check_host_paths() {
  local ignored hostpath prefix part
  local -a parts
  local LC_ALL=C # otherwise the character ranges [A-Za-z] depend on the locale
  ignored="$(git ls-files --others --ignored --exclude-standard -- "${HOST_FILES[@]}")"
  if [[ -n "$ignored" ]]; then
    printf '✗ Ignored files in host paths; the host would use them unseen:\n%s\n' "$ignored" >&2
    printf '  → remove them or use the disposable CI (ADR 0044 point 6).\n' >&2
    exit 1
  fi
  [[ "$(pwd -P)" == "$PWD" ]] || unsafe_host_path "$PWD"
  while IFS= read -r -d '' hostpath; do
    [[ "$hostpath" =~ ^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$ ]] || unsafe_host_path "$hostpath"
    IFS='/' read -ra parts <<<"$hostpath"
    prefix=""
    for part in "${parts[@]}"; do
      [[ "$part" == "." || "$part" == ".." ]] && unsafe_host_path "$hostpath"
      prefix="${prefix:+$prefix/}$part"
      [[ -L "$prefix" ]] && unsafe_host_path "$hostpath"
      [[ -e "$prefix" ]] || break
    done
  done < <(git ls-files -z -- "${HOST_FILES[@]}")
}

origin_untrusted() {
  printf '✗ The remote origin cannot be determined: %s\n' "$1" >&2
  printf '  → set remote.origin.url only in .git/config and remove what redirects it, or use the disposable CI (ADR 0044 point 6).\n' >&2
  exit 1
}

# Provenance of origin: exactly one remote.origin.url, from the config of the repo itself (not from ~/.gitconfig, XDG or
# an include file), and git uses that url unchanged (no url.<x>.insteadOf that redirects it). Other insteadOf or
# include lines may stay.
check_origin_url() {
  local origins count file url expected used
  origins="$(git config --show-origin --get-all remote.origin.url || true)"
  count="$(grep -c . <<<"$origins" || true)"
  [[ "$count" == "0" ]] && origin_untrusted "no remote origin; set it in .git/config and run git fetch origin main"
  [[ "$count" == "1" ]] || origin_untrusted "remote.origin.url has $count values in the git config"
  file="${origins%%$'\t'*}"
  url="${origins#*$'\t'}"
  expected="$(realpath -- "$(git rev-parse --git-common-dir)/config")"
  [[ "$file" == file:* && "$(realpath -- "${file#file:}" 2>/dev/null || true)" == "$expected" ]] ||
    origin_untrusted "remote.origin.url comes from ${file:-unknown}, not from the config of the repo"
  used="$(git ls-remote --get-url origin)"
  [[ "$used" == "$url" ]] || origin_untrusted "git uses $used instead of $url (insteadOf redirects origin)"
}

# The merge-base of HEAD with main as the remote reports it now. If that commit is missing locally, fail closed: only a
# fetch gets it, and the local origin/main is no substitute.
trusted_base() {
  local remote sha base
  local -a limit=()
  check_origin_url
  if command -v timeout >/dev/null 2>&1; then limit=(timeout --kill-after=5s 30); fi
  if ! remote="$("${limit[@]}" git ls-remote origin refs/heads/main 2>/dev/null)"; then
    printf '✗ main at the remote cannot be read, so the host files cannot be compared: run git fetch origin main.\n' >&2
    printf '  → Agent in Claude Code: run the runner command bare, as the only command in the call, from the root, without cd, &&, pipe, redirection or wrapper; otherwise it stays in the sandbox.\n' >&2
    exit 1
  fi
  # Exactly refs/heads/main: ls-remote matches on the tail, so also for example refs/heads/fix/refs/heads/main.
  sha="$(awk -F'\t' '$2=="refs/heads/main"{print $1}' <<<"$remote")"
  if [[ ! "$sha" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || ! git cat-file -e "$sha^{commit}" 2>/dev/null ||
    ! base="$(git merge-base "$sha" HEAD 2>/dev/null)"; then
    printf '✗ main at the remote (%s) is missing locally; run git fetch origin main and try again.\n' "${sha:-unknown}" >&2
    exit 1
  fi
  printf '%s\n' "$base"
}

check_host_files() {
  local changed base
  check_host_paths
  changed="$(git status --porcelain --untracked-files=all -- "${HOST_FILES[@]}")"
  if [[ -n "$changed" ]]; then
    printf '✗ Files the host runs differ from HEAD:\n%s\n' "$changed" >&2
    printf '  → commit them and use the disposable CI; the agent waits for the real gate:slow result.\n' >&2
    exit 1
  fi
  [[ "${CI:-}" == "true" ]] && return 0
  base="$(trusted_base)"
  changed="$(git diff --name-status "$base" -- "${HOST_FILES[@]}")"
  if [[ -n "$changed" ]]; then
    printf '✗ Files the host runs differ from origin/main (merge-base):\n%s\n' "$changed" >&2
    printf '  → use the disposable CI and collect the real gate:slow result (ADR 0044 point 6); no agent override.\n' >&2
    exit 1
  fi
}

allow_changes=false
case "${2:-}" in
  --sta-wijzigingen-toe|--allow-changes) allow_changes=true ;;
esac
if ! $allow_changes; then check_host_files; fi

# Only the needed source paths; never .git, personal settings or loose files from the worktree.
# Git selects tracked and new non-ignored files. So a changed test simply keeps running along.
RUNNER_INPUTS=(src test e2e public scripts rails db package.json pnpm-workspace.yaml
  tsconfig.base.json tsconfig.json tsconfig.node.json tsconfig.web.json
  vitest.config.ts playwright.config.ts vite.config.ts .prettierrc.json index.html)

check_input_path() {
  local prefix="$1"
  while true; do
    [[ -L "$prefix" ]] && unsafe_host_path "$prefix"
    [[ "$prefix" == */* ]] || break
    prefix="${prefix%/*}"
  done
  return 0
}

# Even with an owner override, mount sources and the output directory stay real directories, no symlinks to host files.
for input in "${RUNNER_INPUTS[@]}" node_modules .runner-output; do check_input_path "$input"; done

export RUNNER_INPUT_DIR RUNNER_PRIVATE_CANARY RUNNER_PRIVATE_CANARY_NAME
RUNNER_INPUT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/template-runner-inputs.XXXXXXXX")"
RUNNER_PRIVATE_CANARY="$(mktemp "$PWD/.runner-canary.XXXXXXXX")"
RUNNER_PRIVATE_CANARY_NAME="$(basename "$RUNNER_PRIVATE_CANARY")"
cleanup_inputs() { rm -rf -- "$RUNNER_INPUT_DIR"; rm -f -- "$RUNNER_PRIVATE_CANARY"; }
trap cleanup_inputs EXIT
printf 'synthetic read boundary check\n' > "$RUNNER_PRIVATE_CANARY"

# An untracked file with more than one hardlink can have the same content as a file outside the repo (a
# key, a private file); git does not see that and cp would copy it along. Tracked files stay allowed.
check_untracked_links() {
  local input linked
  while IFS= read -r -d '' input; do
    [[ -f "$input" && ! -L "$input" ]] || continue
    # find is portable (no GNU stat needed); if find fails, the file counts as a hardlink.
    linked="$(find "./$input" -maxdepth 0 -links +1 -print 2>/dev/null || echo fout)"
    if [[ -n "$linked" ]]; then
      printf '✗ Untracked input file is a hardlink (link count > 1): %s\n' "$input" >&2
      printf '  → replace it with a plain copy or commit it; no agent override.\n' >&2
      exit 1
    fi
  done < <(git ls-files --others --exclude-standard -z -- "${RUNNER_INPUTS[@]}")
}
check_untracked_links

git ls-files --cached --others --exclude-standard -z -- "${RUNNER_INPUTS[@]}" > "$RUNNER_INPUT_DIR/files"
while IFS= read -r -d '' input; do
  case "/$input/" in */.env/*|*/.env.*/*) continue ;; esac
  check_input_path "$input"
  [[ -e "$input" ]] || continue # file removed locally
  [[ -f "$input" ]] || unsafe_host_path "$input"
  cp --parents --no-dereference -- "$input" "$RUNNER_INPUT_DIR/"
done < "$RUNNER_INPUT_DIR/files"
rm -- "$RUNNER_INPUT_DIR/files"
mkdir -p "$RUNNER_INPUT_DIR/node_modules"

arrival_order_failed() {
  printf '✗ gen-volgorde: %s\n' "$1" >&2
  printf '  → the build in order of arrival does not run; no agent override.\n' >&2
  exit 1
}

# gen-volgorde (spec template-update, AC-7): the build in order of arrival. scripts/kit/migratie-volgorde.mjs names
# per added migration one line `<naam> <nieuwe naam>`, as soon as there is one that is not later than the newest existing one (all
# added ones, because production applies them after the existing ones in version order); those files
# get the later version only in the copy ($RUNNER_INPUT_DIR), never in the worktree. The helper script is host code under
# scripts (HOST_FILES) and runs with an empty environment: no NODE_OPTIONS or other variable of the caller. Its
# output comes from names in the worktree and is therefore input: every line must be exactly two bare file names of the fixed form
# (no path), the source a regular file in the copy and the target free; otherwise the runner stops.
rename_arrival_order() {
  local lines line from to dir="$RUNNER_INPUT_DIR/db/migrations"
  local form='^([0-9]{14}_[a-z0-9_]+\.sql) ([0-9]{14}_[a-z0-9_]+\.sql)$'
  local LC_ALL=C # otherwise the character ranges [a-z] depend on the locale
  command -v node >/dev/null 2>&1 || arrival_order_failed "node is missing on the host"
  lines="$(env -i PATH="$PATH" HOME="$HOME" GIT_NO_REPLACE_OBJECTS=1 GIT_TERMINAL_PROMPT=0 GIT_CONFIG_NOSYSTEM=1 \
    node scripts/kit/migratie-volgorde.mjs)" || arrival_order_failed "scripts/kit/migratie-volgorde.mjs failed"
  [[ -n "$lines" ]] || arrival_order_failed "no added migration that is older than an existing one"
  [[ -d "$dir" && ! -L "$dir" ]] || arrival_order_failed "db/migrations is missing in the input directory"
  while IFS= read -r line; do
    [[ "$line" =~ $form ]] || arrival_order_failed "unexpected line from scripts/kit/migratie-volgorde.mjs"
    from="${BASH_REMATCH[1]}"
    to="${BASH_REMATCH[2]}"
    [[ -f "$dir/$from" && ! -L "$dir/$from" ]] || arrival_order_failed "$from is not a regular file in the input directory"
    [[ ! -e "$dir/$to" && ! -L "$dir/$to" ]] || arrival_order_failed "$to already exists in the input directory"
    mv -- "$dir/$from" "$dir/$to"
  done <<<"$lines"
}
if [[ "$suite" == "gen-volgorde" ]]; then rename_arrival_order; fi

# No influence of the shell on compose: fixed files, own project name, never .env or .env.local.
while IFS= read -r name; do unset "$name"; done < <(compgen -e | grep '^COMPOSE_' || true)
export RUNNER_UID RUNNER_GID
RUNNER_UID="$(id -u)"
RUNNER_GID="$(id -g)"
project="template-test-$(printf '%s' "$PWD" | sha256sum | cut -c1-12)"
COMPOSE=(docker compose -f compose.yaml --project-directory . --project-name "$project" --env-file db/test.env --profile test)
compose() { "${COMPOSE[@]}" "$@"; }

# Pull images first, every attempt bounded: a hanging pull (seen on mcr.microsoft.com) otherwise ate up the whole
# timeout of gate:slow and ended as "cancelled" without a cause. A healthy pull takes well under a minute in CI.
pull_images() {
  local attempt status
  for attempt in 1 2 3; do
    status=0
    timeout --kill-after=10s 300 "${COMPOSE[@]}" pull --ignore-buildable --include-deps "${services[@]}" || status=$?
    if (( status == 0 )); then return 0; fi
    # A pull that hung (124, or 137 after the kill) had a docker to talk to; one that failed by itself may have none.
    if (( status != 124 && status != 137 )) && ! timeout --kill-after=10s 30 docker info >/dev/null 2>&1; then
      printf '✗ docker cannot be reached: not installed, not running, or no access. Fix that, or push and let CI run it.\n' >&2
      exit 1
    fi
    printf '✗ pulling images: attempt %s of 3 failed or hung longer than 300 s.\n' "$attempt" >&2
  done
  printf '✗ pulling images failed after 3 attempts; the registry is slow or unreachable. Run the job again later.\n' >&2
  exit 1
}

mkdir -p .runner-output
cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  cleanup_inputs
}
trap cleanup EXIT
compose down --volumes --remove-orphans >/dev/null 2>&1 || true
pull_images
# db and early keep running after a red service (lesson #1080): pgTAP rolls back every test, so the integration tests get the same
# fresh database and one CI round shows all errors. gen, gen-volgorde and ui stay fail-fast (gen-schema follows
# gen-snapshot).
red=()
for service in "${services[@]}"; do
  if ! compose run --rm --build "$service"; then
    # First show why (migrations, pooler, Mailpit), only then clean up via the trap.
    # early-runner ends with its own sorted list of failures; that stays the last thing in the log.
    if [[ "$service" == "early-runner" ]]; then red+=("$service"); continue; fi
    printf '\n✗ %s failed. Logs of the test services:\n' "$service" >&2
    compose logs --no-color --tail=60 test-db test-migrate test-pooler test-mailpit >&2 || true
    [[ "$suite" == "db" || "$suite" == "early" ]] || exit 1
    red+=("$service")
  fi
done
if ((${#red[@]} > 0)); then
  printf '\n✗ red: %s\n' "${red[*]}" >&2
  exit 1
fi
