#!/usr/bin/env bash
# Installation of the toolchain in a cloud environment of Claude Code (README, Cloud): what scripts/bootstrap.sh does locally,
# without the machine check (no local stack runs in the VM). The field "Setup script" of the environment holds not this
# script but scripts/cloud-environment.sh: that starts in the directory above the clone and runs this script of every repo below it, so
# one environment for all repos from the template. By hand in a session: bash scripts/cloud-setup.sh.
# Idempotent, holds nothing confidential. Network only via the default allowlist of the environment ("Trusted"): mise from github.com,
# then what mise install and pnpm install fetch. mise.run is not on that allowlist, hence the release binary. If
# the proxy refuses the GitHub API (mise install), a fallback per tool fetches the exact same version with a checksum.
# Node and pnpm get on PATH via three routes, none of them fatal on its own: links in ~/.local/bin (the only one that also
# reaches hooks and git hooks), a line in CLAUDE_ENV_FILE and the same line in ~/.bashrc. bubblewrap and socat (for the
# cage) are not fatal: the session also starts without them. See docs/ENVIRONMENT.md.
set -euo pipefail
# PATH from before our own change: the final check looks at which node hooks and git hooks find on it.
PATH_BEFORE="$PATH"
cd "$(dirname "$0")/.."

# System packages for the cage, only when they are missing (idempotent). Without root via sudo. Not fatal: the session starts
# without them, and the cage itself reports that bubblewrap is missing (scripts/kit/cage.mjs).
packages=()
command -v bwrap >/dev/null || packages+=(bubblewrap)
command -v socat >/dev/null || packages+=(socat)
if ((${#packages[@]} > 0)); then
  as_root=()
  [[ "$(id -u)" -eq 0 ]] || as_root=(sudo)
  apt_status=0
  "${as_root[@]}" apt-get update || apt_status=$?
  ((apt_status != 0)) || "${as_root[@]}" apt-get install -y "${packages[@]}" || apt_status=$?
  if ((apt_status != 0)); then
    printf '! bubblewrap and socat not installed (apt-get exit %s); the cage cannot start\n' "$apt_status" >&2
  fi
fi

# A shallow clone (what a cloud session gets) makes `pnpm ratchet` red with unrelated messages
# (lesson #1558): blame-ignore-revs SHAs are not reachable and the merge-base with origin/main is missing. An explicit
# refspec, because a single-branch clone may not map main in its fetch refspec; so origin/main is (re)created with its full
# history. No-op when the clone is not shallow. Not fatal: the gates then say what is missing.
if [[ "$(git rev-parse --is-shallow-repository 2>/dev/null)" == true ]]; then
  git fetch --unshallow origin +refs/heads/main:refs/remotes/origin/main ||
    printf '! shallow clone not unshallowed; run: git fetch --unshallow origin main\n' >&2
fi

# A step that needs the network: on an error a readable diagnosis instead of only the error of the command (set -e).
network() {
  local step="$1"
  shift
  "$@" && return 0
  local status=$?
  # Only host and port: a proxy URL can hold credentials.
  local proxy="${HTTPS_PROXY:-${https_proxy:-empty}}"
  proxy="${proxy#*://}"
  proxy="${proxy##*@}"
  {
    printf '✗ %s failed (exit %s): probably no network.\n' "$step" "$status"
    printf '  → is network access of the environment set to Trusted (claude.ai/code)? Is the proxy reachable (HTTPS_PROXY=%s)?\n' "$proxy"
    printf '  → see docs/ENVIRONMENT.md, Problemen.\n'
  } >&2
  exit "$status"
}

# Fallback for one tool from mise.toml: exactly the version mise would install (mise current reads mise.toml and for
# pnpm package.json), from a source the proxy lets through, with a check on the content. Then mise link, so that mise exec,
# the shims and lefthook find the tool as if mise installed it itself.
FALLBACK="$HOME/.local/share/mise-fallback"

# Compare the content with the checksum file of the source itself; no line or another hash: stop, link nothing.
check_sha256() {
  local file="$1" sums="$2" name="$3" expected
  expected="$(awk -v n="$name" '$2 == n || $2 == "*" n { print $1; exit }' "$sums")"
  if [[ -z "$expected" ]] || ! printf '%s  %s\n' "$expected" "$file" | sha256sum -c --status; then
    printf '✗ checksum of %s does not match or is missing in %s; nothing installed.\n' "$name" "${sums##*/}" >&2
    exit 1
  fi
}

# Fetch the file and the checksum file into a temporary directory and check the content; echoes the path of the file.
fetch_file() {
  local base="$1" name="$2" sums="$3" tmp
  tmp="$(mktemp -d)"
  network "$name download" curl -fsSL -o "$tmp/$name" "$base/$name"
  network "$sums download" curl -fsSL -o "$tmp/$sums" "$base/$sums"
  check_sha256 "$tmp/$name" "$tmp/$sums" "$name" >&2
  printf '%s\n' "$tmp/$name"
}

terugval() {
  local tool="$1" version target file
  version="$(mise current "$tool" 2>/dev/null)"
  [[ -n "$version" ]] || { printf '✗ no version for %s in mise.toml\n' "$tool" >&2; exit 1; }
  target="$FALLBACK/$tool-$version"
  rm -rf "$target"
  mkdir -p "$target"
  case "$tool" in
    # nodejs.org is on the allowlist; SHASUMS256.txt of the same release.
    node)
      file="$(fetch_file "https://nodejs.org/dist/v$version" "node-v$version-linux-$arch.tar.gz" SHASUMS256.txt)"
      tar -xzf "$file" -C "$target" --strip-components=1 ;;
    # registry.npmjs.org bypasses the proxy; npm checks the integrity (sha512) from the registry.
    pnpm | dbmate)
      network "$tool $version via npm" mise exec node -- npm install --global --prefix "$target" --no-fund --no-audit \
        "$tool@$version" ;;
    # Release downloads from github.com do pass the proxy, the API does not; checksum file of the same release.
    betterleaks)
      file="$(fetch_file "https://github.com/betterleaks/betterleaks/releases/download/v$version" \
        "betterleaks_${version}_linux_$arch.tar.gz" checksums.txt)"
      tar -xzf "$file" -C "$target" betterleaks ;;
    osv-scanner)
      file="$(fetch_file "https://github.com/google/osv-scanner/releases/download/v$version" \
        "osv-scanner_linux_${arch/x64/amd64}" osv-scanner_SHA256SUMS)"
      install -m 0755 "$file" "$target/osv-scanner" ;;
    *) printf '✗ no fallback for %s; add one in scripts/cloud-setup.sh\n' "$tool" >&2; exit 1 ;;
  esac
  [[ -z "${file:-}" ]] || rm -rf "${file%/*}"
  MISE_LOG_LEVEL=error mise link --force "$tool@$version" "$target"
  printf '✓ %s %s via fallback\n' "$tool" "$version"
}

# Pre-check from scripts/kit/toolchain.mjs, the same one facts.mjs runs at the start of every session.
CHECK="const { toolchainProblemIn } = await import('./scripts/kit/toolchain.mjs'); "
CHECK+="const problem = toolchainProblemIn(process.cwd()); "
CHECK+="if (problem !== null) { console.error(problem); process.exit(1); } "
CHECK+="console.log('✓ toolchain complete (scripts/kit/toolchain.mjs)');"

case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "✗ unknown architecture $(uname -m)" >&2; exit 1 ;;
esac

# Same version as jdx/mise-action in .github/workflows/.
MISE_VERSION=v2026.9.18
export PATH="$HOME/.local/bin:$PATH"

if ! command -v mise >/dev/null; then
  mkdir -p "$HOME/.local/bin"
  network "fetching mise from github.com" curl -fsSL -o "$HOME/.local/bin/mise" \
    "https://github.com/jdx/mise/releases/download/$MISE_VERSION/mise-$MISE_VERSION-linux-$arch"
  chmod +x "$HOME/.local/bin/mise"
fi

mise trust
# mise install asks the GitHub API for the aqua tools (pnpm, dbmate, betterleaks, osv-scanner); the proxy of a
# cloud session refuses it for repos not attached to the session. Then the fallback below fills in; whatever is still
# missing after that stops the script.
if ! mise install; then
  printf '! mise install incomplete: fallback for the missing tools (docs/ENVIRONMENT.md, Terugval).\n' >&2
fi
# No silent installation attempt on every mise exec for a tool that already failed here.
export MISE_EXEC_AUTO_INSTALL=false
for tool in node pnpm dbmate betterleaks osv-scanner; do
  mise where "$tool" >/dev/null 2>&1 || terugval "$tool"
done
absent="$(mise ls --missing 2>/dev/null)"
if [[ -n "$absent" ]]; then
  printf '✗ tools from mise.toml are missing, also after the fallback:\n%s\n  → see docs/ENVIRONMENT.md, Terugval.\n' "$absent" >&2
  exit 1
fi

# Route 1: ~/.local/bin/<tool> as a link to the binary that `mise which` gives, not to a mise shim (a shim
# refuses in a directory with an untrusted mise.toml). In the cloud ~/.local/bin comes before the system node on PATH, also
# for hooks and git hooks, which start node via PATH. A link that is already right is left alone.
link_tool() {
  local tool="$1" file_path link="$HOME/.local/bin/$1"
  file_path="$(mise which "$tool" 2>/dev/null)" || file_path=""
  if [[ -z "$file_path" ]]; then
    printf '! no link ~/.local/bin/%s: mise which %s gave no path\n' "$tool" "$tool" >&2
    return 1
  fi
  if [[ -e "$link" && ! -L "$link" ]]; then
    printf '! no link ~/.local/bin/%s: a file is already there\n' "$tool" >&2
    return 1
  fi
  [[ "$(readlink "$link" 2>/dev/null)" != "$file_path" ]] || return 0
  if ! { mkdir -p "$HOME/.local/bin" && ln -sfn "$file_path" "$link"; } 2>/dev/null; then
    printf '! no link ~/.local/bin/%s: not writable\n' "$tool" >&2
    return 1
  fi
}
links_made=1
link_tool node || links_made=0
link_tool pnpm || links_made=0
pin="$(mise current node 2>/dev/null)" || pin=""

# Routes 2 and 3: the same line in CLAUDE_ENV_FILE (if set) and in ~/.bashrc, for the Bash tool. ~/.local/bin before the
# shims, so that the link wins there too. Single quotes: $HOME and $PATH are filled in only when loading.
LINE='export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"'
write_line() {
  { grep -qxF "$LINE" "$1" || printf '%s\n' "$LINE" >>"$1"; } 2>/dev/null
}
env_file=0
if [[ -n "${CLAUDE_ENV_FILE:-}" ]]; then
  if write_line "$CLAUDE_ENV_FILE"; then
    env_file=1
  else
    printf '! CLAUDE_ENV_FILE (%s) not writable\n' "$CLAUDE_ENV_FILE" >&2
  fi
fi
bashrc=0
write_line "$HOME/.bashrc" && bashrc=1

# One installation path for pnpm (spec pnpm-sandbox-installatie): the module puts the store lock of pnpm 12 in its own
# directory (ADR 0110) and classifies an error itself (network or not, with the line about Trusted), so without the network wrapper.
mise exec -- node scripts/kit/pnpm-install.mjs --mode setup --cloud
# lefthook has no postinstall (pnpm-workspace.yaml: allowBuilds); the hooks come only from here.
mise exec -- pnpm exec lefthook install
# Evidence: the same pre-check as every session (exact Node and pnpm version, node_modules), now right at setup.
mise exec -- node --input-type=module -e "$CHECK"

# Final check: which node do hooks and git hooks find on the PATH from before this script? Route 1 works only when that is the
# pinned version and both links are in place. Fails only when routes 2 and 3 were not written either.
found="$( (PATH="$PATH_BEFORE" && node --version) 2>/dev/null)" || found=""
found="${found:-none}"
route1=0
[[ "$links_made" -eq 0 || -z "$pin" || "${found#v}" != "$pin" ]] || route1=1
if ((bashrc == 0)); then
  via=""
  if ((route1)); then via='~/.local/bin'; elif ((env_file)); then via=CLAUDE_ENV_FILE; fi
  [[ -z "$via" ]] || printf '! ~/.bashrc not writable; PATH goes through %s\n' "$via" >&2
fi
if ((route1 == 0)); then
  if ((env_file == 0 && bashrc == 0)); then
    printf '✗ node on PATH is %s, expected %s: ~/.local/bin is not before the system node and CLAUDE_ENV_FILE and ~/.bashrc are not writable → see docs/ENVIRONMENT.md, Problemen\n' \
      "$found" "${pin:-unknown}" >&2
    exit 1
  fi
  printf '! ~/.local/bin is not before the system node: hooks and git hooks stay on %s\n' "$found" >&2
fi
