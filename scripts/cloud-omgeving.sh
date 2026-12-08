#!/bin/sh
# Content for the field "Setup script" of a cloud environment of Claude Code (docs/ENVIRONMENT.md, Opzetten). The field
# runs in the directory above the clone, so this script looks for scripts/cloud-setup.sh below the start directory:
# in the directory itself (started in the root of a repo) and one level deeper (<naam>/scripts/), not in node_modules.
# Every script found runs, in fixed order (LC_ALL=C). Exit code: that of the first script that fails, otherwise 0;
# nothing found is exit 1. It holds no repo name: one environment serves every repo that brings this script. POSIX sh:
# it was not measured whether the field runs its text with bash or with sh.
set -u
start="$PWD"
status=0
gevonden=0
lijst="$(find "$start" -mindepth 2 -maxdepth 3 -path '*/scripts/cloud-setup.sh' -not -path '*/node_modules/*' | LC_ALL=C sort)"
while IFS= read -r script; do
  [ -n "$script" ] || continue
  gevonden=1
  printf '→ %s\n' "$script"
  # stdin from /dev/null: a step of the script (apt-get, pnpm) otherwise reads up the rest of the list below.
  bash "$script" </dev/null
  code=$?
  if [ "$code" -ne 0 ] && [ "$status" -eq 0 ]; then status=$code; fi
done <<EOF
$lijst
EOF
if [ "$gevonden" -eq 0 ]; then
  printf '✗ scripts/cloud-setup.sh niet gevonden onder %s\n' "$start" >&2
  exit 1
fi
exit "$status"
