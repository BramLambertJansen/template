#!/usr/bin/env bash
# Setup of a new clone, run once per clone by a person: the toolchain of mise.toml, the packages of the lockfile and the
# git hooks of lefthook.yml. lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds), so the hooks come only from
# here. Needed beforehand: mise and Docker; Claude Code, if installed, at least min_claude. Running again is safe.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v mise >/dev/null 2>&1 || { echo '✗ mise is missing → install it first: https://mise.jdx.dev' >&2; exit 1; }
min_claude=2.1.314
if command -v claude >/dev/null 2>&1; then
  # An unreadable version is empty here and sorts below the minimum.
  claude_version="$(claude --version 2>/dev/null | sed -nE '1s/^([0-9]+\.[0-9]+\.[0-9]+).*/\1/p' || true)"
  if [[ "$(printf '%s\n' "$min_claude" "$claude_version" | sort -V | head -1)" != "$min_claude" ]]; then
    if [[ -n "$claude_version" ]]; then
      echo "✗ Claude Code $claude_version is too old: the minimum is $min_claude → update Claude Code" >&2
    else
      echo "✗ Claude Code version unreadable: the minimum is $min_claude → run claude --version to see why" >&2
    fi
    exit 1
  fi
fi
mise trust
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm exec lefthook install
command -v bwrap >/dev/null 2>&1 ||
  echo '! bubblewrap is missing: scripts/kit/kooi.mjs (destructive commands) and its tests need it (Ubuntu: sudo apt-get install bubblewrap)' >&2
echo '✓ ready: start the app with pnpm dev'
