#!/usr/bin/env bash
# Setup of a new clone, run once per clone by a person: the toolchain of mise.toml, the packages of the lockfile and the
# git hooks of lefthook.yml. lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds), so the hooks come only from
# here. Needed beforehand: mise and Docker. Running again is safe.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v mise >/dev/null 2>&1 || { echo '✗ mise is missing → install it first: https://mise.jdx.dev' >&2; exit 1; }
mise trust
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm exec lefthook install
command -v bwrap >/dev/null 2>&1 ||
  echo '! bubblewrap is missing: scripts/kit/kooi.mjs (destructive commands) and its tests need it (Ubuntu: sudo apt-get install bubblewrap)' >&2
echo '✓ ready: start the app with pnpm dev'
