#!/usr/bin/env bash
# Once after cloning, by the owner (framework §8: the owner installs the toolchain, not the agent).
# Beforehand: the machine from docs/nieuwe-app.md (Ubuntu 24.04 or 26.04, native or WSL2, Docker Engine, mise, gh, bubblewrap, socat).
# Writes the result per step to .template/bootstrap.json (spec nieuwe-app-script, behavior 9), also on an error (trap on
# EXIT): the failing step `fout`, the steps after it `overgeslagen`. With printf, without Node or jq: with a failing
# `mise install` there is no Node. At the start our own old file and that of the machine check are removed.
set -euo pipefail
cd "$(dirname "$0")/.."

step_ids=(mise-trust mise-install pnpm-install lefthook doctor-machine)
step_texts=(
  'mise trust'
  'mise install (toolchain uit mise.toml)'
  'pnpm install --frozen-lockfile'
  'lefthook install (git-hooks)'
  'scripts/doctor.sh --machine'
)
step_fixes=(
  'lees de fout hierboven en draai scripts/bootstrap.sh opnieuw'
  'lees de fout hierboven (netwerk, mise.toml) en draai scripts/bootstrap.sh opnieuw'
  'lees de fout hierboven (netwerk, lockfile) en draai scripts/bootstrap.sh opnieuw'
  'lees de fout hierboven en draai scripts/bootstrap.sh opnieuw'
  'lees de ✗-regels hierboven en .template/doctor-machine.json; herstel en draai scripts/bootstrap.sh opnieuw'
)
done_steps=0

write_result() {
  local code="$1" head uitslag=ok json="" status herstel i
  if ((code != 0)); then uitslag=fout; fi
  for i in "${!step_ids[@]}"; do
    status=overgeslagen
    herstel=null
    if ((i < done_steps)); then
      status=ok
    elif ((i == done_steps && code != 0)); then
      status=fout
      herstel="\"${step_fixes[$i]}\""
    fi
    json+="${json:+,}{\"id\":\"${step_ids[$i]}\",\"status\":\"$status\",\"melding\":\"${step_texts[$i]}\",\"herstel\":$herstel}"
  done
  head="$(git rev-parse HEAD 2>/dev/null || true)"
  if [[ "$head" =~ ^[0-9a-f]{40,64}$ ]]; then head="\"$head\""; else head=null; fi
  mkdir -p .template 2>/dev/null || return 0
  printf '{"schema":1,"commando":"bootstrap","tijd":"%s","head":%s,"dryRun":false,"uitslag":"%s","stappen":[%s],"gegevens":{}}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$head" "$uitslag" "$json" >.template/bootstrap.json 2>/dev/null || true
}

rm -f .template/bootstrap.json .template/doctor-machine.json
trap 'write_result $?' EXIT

mise trust
done_steps=1
mise install
done_steps=2
# One installation path for pnpm (spec pnpm-sandbox-installatie): the module sets the store lock (ADR 0110) and the message.
mise exec -- node scripts/kit/pnpm-installeer.mjs --modus setup
done_steps=3
# lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds); the hooks come only from here.
mise exec -- pnpm exec lefthook install
done_steps=4
scripts/doctor.sh --machine
done_steps=5
