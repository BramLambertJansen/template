#!/usr/bin/env bash
# Setup of this app in a cloud session of Claude Code: what scripts/bootstrap.sh does on your own computer, without
# Docker and without mise installed beforehand. Starter overlay of the template's cloud setup script.
#
# Set up the environment once on claude.ai/code, with network access Trusted. Put in its field "Setup script" the text of
# https://github.com/BramLambertJansen/template/blob/main/scripts/cloud-environment.sh : it runs this script of your clone.
# Start a session with one repository. Claude Code runs the field once and keeps the result: after an update with another
# version of Node or pnpm, change the text in the field (a comment line is enough) and start a new session.
# Running the script again is safe.
#
# When it stops: the line with ✗ says at which step. A network error: check the network access of the environment. A tool
# or checksum of the fallback: the versions come from mise.toml, a file of the kit, so report it as a problem of the kit.
#
# Network only via the default allowlist of "Trusted": mise from github.com (mise.run is not on that list), then what mise
# install and pnpm install fetch. The proxy can refuse the GitHub API that mise install asks: a fallback per tool then
# fetches the same version. Node and pnpm get on PATH via links in ~/.local/bin (also for git hooks), a line in
# CLAUDE_ENV_FILE and the same line in ~/.bashrc. bubblewrap and socat (for the cage) are not required to start.
set -euo pipefail
# PATH from before our own change: the final check looks at which node hooks and git hooks find on it.
PATH_VOOR="$PATH"
cd "$(dirname "$0")/.."

# System packages for the cage, only when they are missing (idempotent). Without root via sudo. Not fatal: the session starts
# without them, and the cage itself reports that bubblewrap is missing (scripts/kit/cage.mjs).
pakketten=()
command -v bwrap >/dev/null || pakketten+=(bubblewrap)
command -v socat >/dev/null || pakketten+=(socat)
if ((${#pakketten[@]} > 0)); then
  as_root=()
  [[ "$(id -u)" -eq 0 ]] || as_root=(sudo)
  apt_status=0
  "${as_root[@]}" apt-get update || apt_status=$?
  ((apt_status != 0)) || "${as_root[@]}" apt-get install -y "${pakketten[@]}" || apt_status=$?
  if ((apt_status != 0)); then
    printf '! bubblewrap and socat not installed (apt-get exit %s); the cage cannot start\n' "$apt_status" >&2
  fi
fi

# A shallow clone (what a cloud session gets) has no history and no merge-base with origin/main,
# which checks of the kit need. An explicit refspec, because a single-branch clone may not map main in its fetch
# refspec; so origin/main is (re)created with its full history. No-op when the clone is not shallow. Not fatal: the gates then say what is missing.
if [[ "$(git rev-parse --is-shallow-repository 2>/dev/null)" == true ]]; then
  git fetch --unshallow origin +refs/heads/main:refs/remotes/origin/main ||
    printf '! shallow clone not unshallowed; run: git fetch --unshallow origin main\n' >&2
fi

# A step that needs the network: on an error a readable diagnosis instead of only the error of the command (set -e).
netwerk() {
  local stap="$1"
  shift
  "$@" && return 0
  local status=$?
  # Only host and port: a proxy URL can hold credentials.
  local proxy="${HTTPS_PROXY:-${https_proxy:-empty}}"
  proxy="${proxy#*://}"
  proxy="${proxy##*@}"
  {
    printf '✗ %s failed (exit %s): probably no network.\n' "$stap" "$status"
    printf '  → is network access of the environment set to Trusted (claude.ai/code)? Is the proxy reachable (HTTPS_PROXY=%s)?\n' "$proxy"
    printf '  → see the top of scripts/cloud-setup.sh.\n'
  } >&2
  exit "$status"
}

# Fallback for one tool from mise.toml: exactly the version mise would install (mise current reads mise.toml and for
# pnpm package.json), from a source the proxy lets through, with a check on the content. Then mise link, so that mise exec,
# the shims and lefthook find the tool as if mise installed it itself.
TERUGVAL="$HOME/.local/share/mise-terugval"

# Compare the content with the checksum file of the source itself; no line or another hash: stop, link nothing.
controleer_sha256() {
  local bestand="$1" sums="$2" naam="$3" verwacht
  verwacht="$(awk -v n="$naam" '$2 == n || $2 == "*" n { print $1; exit }' "$sums")"
  if [[ -z "$verwacht" ]] || ! printf '%s  %s\n' "$verwacht" "$bestand" | sha256sum -c --status; then
    printf '✗ checksum of %s does not match or is missing in %s; nothing installed.\n' "$naam" "${sums##*/}" >&2
    exit 1
  fi
}

# Fetch the file and the checksum file into a temporary directory and check the content; echoes the path of the file.
ophalen() {
  local basis="$1" naam="$2" sums="$3" tmp
  tmp="$(mktemp -d)"
  netwerk "$naam download" curl -fsSL -o "$tmp/$naam" "$basis/$naam"
  netwerk "$sums download" curl -fsSL -o "$tmp/$sums" "$basis/$sums"
  controleer_sha256 "$tmp/$naam" "$tmp/$sums" "$naam" >&2
  printf '%s\n' "$tmp/$naam"
}

terugval() {
  local tool="$1" versie doel bestand
  versie="$(mise current "$tool" 2>/dev/null)"
  [[ -n "$versie" ]] || { printf '✗ no version for %s in mise.toml\n' "$tool" >&2; exit 1; }
  doel="$TERUGVAL/$tool-$versie"
  rm -rf "$doel"
  mkdir -p "$doel"
  case "$tool" in
    # nodejs.org is on the allowlist; SHASUMS256.txt of the same release.
    node)
      bestand="$(ophalen "https://nodejs.org/dist/v$versie" "node-v$versie-linux-$arch.tar.gz" SHASUMS256.txt)"
      tar -xzf "$bestand" -C "$doel" --strip-components=1 ;;
    # registry.npmjs.org bypasses the proxy; npm checks the integrity (sha512) from the registry.
    pnpm | dbmate)
      netwerk "$tool $versie via npm" mise exec node -- npm install --global --prefix "$doel" --no-fund --no-audit \
        "$tool@$versie" ;;
    # Release downloads from github.com do pass the proxy, the API does not; checksum file of the same release.
    betterleaks)
      bestand="$(ophalen "https://github.com/betterleaks/betterleaks/releases/download/v$versie" \
        "betterleaks_${versie}_linux_$arch.tar.gz" checksums.txt)"
      tar -xzf "$bestand" -C "$doel" betterleaks ;;
    osv-scanner)
      bestand="$(ophalen "https://github.com/google/osv-scanner/releases/download/v$versie" \
        "osv-scanner_linux_${arch/x64/amd64}" osv-scanner_SHA256SUMS)"
      install -m 0755 "$bestand" "$doel/osv-scanner" ;;
    *) printf '✗ no fallback for %s; report this as a problem of the kit\n' "$tool" >&2; exit 1 ;;
  esac
  [[ -z "${bestand:-}" ]] || rm -rf "${bestand%/*}"
  MISE_LOG_LEVEL=error mise link --force "$tool@$versie" "$doel"
  printf '✓ %s %s via fallback\n' "$tool" "$versie"
}

case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "✗ unknown architecture $(uname -m)" >&2; exit 1 ;;
esac

MISE_VERSION=v2026.9.18
export PATH="$HOME/.local/bin:$PATH"

if ! command -v mise >/dev/null; then
  mkdir -p "$HOME/.local/bin"
  netwerk "fetching mise from github.com" curl -fsSL -o "$HOME/.local/bin/mise" \
    "https://github.com/jdx/mise/releases/download/$MISE_VERSION/mise-$MISE_VERSION-linux-$arch"
  chmod +x "$HOME/.local/bin/mise"
fi

mise trust
# mise install asks the GitHub API for the aqua tools (pnpm, dbmate, betterleaks, osv-scanner); the proxy of a
# cloud session refuses it for repos not attached to the session. Then the fallback below fills in; whatever is still
# missing after that stops the script.
if ! mise install; then
  printf '! mise install incomplete: fallback for the missing tools (see the top of scripts/cloud-setup.sh).\n' >&2
fi
# No silent installation attempt on every mise exec for a tool that already failed here.
export MISE_EXEC_AUTO_INSTALL=false
for tool in node pnpm dbmate betterleaks osv-scanner; do
  mise where "$tool" >/dev/null 2>&1 || terugval "$tool"
done
ontbreekt="$(mise ls --missing 2>/dev/null)"
if [[ -n "$ontbreekt" ]]; then
  printf '✗ tools from mise.toml are missing, also after the fallback:\n%s\n  → see the top of scripts/cloud-setup.sh.\n' "$ontbreekt" >&2
  exit 1
fi

# Route 1: ~/.local/bin/<tool> as a link to the binary that `mise which` gives, not to a mise shim (a shim
# refuses in a directory with an untrusted mise.toml). In the cloud ~/.local/bin comes before the system node on PATH, also
# for hooks and git hooks, which start node via PATH. A link that is already right is left alone.
koppel() {
  local tool="$1" pad link="$HOME/.local/bin/$1"
  pad="$(mise which "$tool" 2>/dev/null)" || pad=""
  if [[ -z "$pad" ]]; then
    printf '! no link ~/.local/bin/%s: mise which %s gave no path\n' "$tool" "$tool" >&2
    return 1
  fi
  if [[ -e "$link" && ! -L "$link" ]]; then
    printf '! no link ~/.local/bin/%s: a file is already there\n' "$tool" >&2
    return 1
  fi
  [[ "$(readlink "$link" 2>/dev/null)" != "$pad" ]] || return 0
  if ! { mkdir -p "$HOME/.local/bin" && ln -sfn "$pad" "$link"; } 2>/dev/null; then
    printf '! no link ~/.local/bin/%s: not writable\n' "$tool" >&2
    return 1
  fi
}
koppelingen=1
koppel node || koppelingen=0
koppel pnpm || koppelingen=0
pin="$(mise current node 2>/dev/null)" || pin=""

# Routes 2 and 3: the same line in CLAUDE_ENV_FILE (if set) and in ~/.bashrc, for the Bash tool. ~/.local/bin before the
# shims, so that the link wins there too. Single quotes: $HOME and $PATH are filled in only when loading.
REGEL='export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"'
schrijf_regel() {
  { grep -qxF "$REGEL" "$1" || printf '%s\n' "$REGEL" >>"$1"; } 2>/dev/null
}
env_bestand=0
if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
  if schrijf_regel "$CLAUDE_ENV_FILE"; then
    env_bestand=1
  else
    printf '! CLAUDE_ENV_FILE (%s) not writable\n' "$CLAUDE_ENV_FILE" >&2
  fi
fi
bashrc=0
schrijf_regel "$HOME/.bashrc" && bashrc=1

# The packages exactly as the lockfile says. A second run has no terminal: without the flag pnpm then stops instead of
# replacing node_modules.
install_status=0
mise exec -- pnpm install --frozen-lockfile --config.confirm-modules-purge=false || install_status=$?
if ((install_status != 0)); then
  {
    printf '✗ pnpm install failed (exit %s): see the pnpm error above.\n' "$install_status"
    printf '  → if it is a network error: is network access of the environment set to Trusted (claude.ai/code)?\n'
  } >&2
  exit "$install_status"
fi
# lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds); the hooks come only from here.
mise exec -- pnpm exec lefthook install

# Final check: which node do hooks and git hooks find on the PATH from before this script? Route 1 works only when that is the
# pinned version and both links are in place. Fails only when routes 2 and 3 were not written either.
gevonden="$( (PATH="$PATH_VOOR" && node --version) 2>/dev/null)" || gevonden=""
gevonden="${gevonden:-none}"
route1=0
[[ "$koppelingen" -eq 0 || -z "$pin" || "${gevonden#v}" != "$pin" ]] || route1=1
if ((bashrc == 0)); then
  via=""
  if ((route1)); then via='~/.local/bin'; elif ((env_bestand)); then via=CLAUDE_ENV_FILE; fi
  [[ -z "$via" ]] || printf '! ~/.bashrc not writable; PATH goes through %s\n' "$via" >&2
fi
if ((route1 == 0)); then
  if ((env_bestand == 0 && bashrc == 0)); then
    printf '✗ node on PATH is %s, expected %s: ~/.local/bin is not before the system node and CLAUDE_ENV_FILE and ~/.bashrc are not writable → see the top of scripts/cloud-setup.sh\n' \
      "$gevonden" "${pin:-unknown}" >&2
    exit 1
  fi
  printf '! ~/.local/bin is not before the system node: hooks and git hooks stay on %s\n' "$gevonden" >&2
fi
