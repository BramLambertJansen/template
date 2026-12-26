#!/usr/bin/env bash
# Checks the production image (ADR 0049) without an API database: first that the image stops without a jobs connection
# (startup check) and with APP_ENV=local or test, then starts with APP_ENV=staging, valid, non-demo secrets and its own Postgres for app_jobs;
# then: not as root, liveness 200, readiness 503 (no database), SPA with CSP, API error as { code, requestId },
# and stopped cleanly after SIGTERM (exit code 0). For CI and the owner; the agent uses no docker.
# With SMOKE_BROWSER=1 then also the browser smoke (e2e/*.smoke.spec.ts, playwright.smoke.config.ts): the bundle loads
# and router and error screen render, without a CSP violation, uncaught JS error, failed asset or unexpected
# console.error. Needs node_modules
# (pnpm install) and runs in the Playwright image of compose.yaml (ui-runner), without internet, with limited
# source input.
# GET /api/health shows the template version from src/core/shared/template-version.ts. With EXPECT_BUILD_SHA=<sha>
# (the image is built with --build-arg BUILD_SHA=<sha>) it also shows that build; without that variable build must be
# absent.
# Usage: [SMOKE_BROWSER=1] [EXPECT_BUILD_SHA=<sha>] scripts/check-image.sh <image>
set -euo pipefail

image="${1:?Usage: scripts/check-image.sh <image>}"
name="check-image-$$"
net="${name}-net"
port=18080
secret="$(head -c 48 /dev/urandom | base64 | tr -d '\n/+=')"
dbpass="$(head -c 24 /dev/urandom | base64 | tr -d '\n/+=')"
jobspass="$(head -c 24 /dev/urandom | base64 | tr -d '\n/+=')"
# Own Postgres for the role app_jobs (spec achtergrondtaken, AC-17): otherwise the startup check (ADR 0049 point 3)
# does not let the image start. A regular bridge (not --internal), so that the app port stays reachable on the host.
dbname="${name}-jobs-db"
dbnet="${name}-jobs-net"
repo="$(cd "$(dirname "$0")/.." && pwd)"
smoke_input=""

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker rm -f "$dbname" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  docker network rm "$dbnet" >/dev/null 2>&1 || true
  if [[ -n "$smoke_input" ]]; then rm -rf -- "$smoke_input"; fi
}
trap cleanup EXIT

fail() { printf '✗ %s\n' "$1" >&2; docker logs "$name" >&2 || true; exit 1; }

# The version the image must show, from the source file (spec release-versie).
version_file="src/core/shared/template-version.ts"
expected_version="$(sed -n "s/^export const TEMPLATE_VERSION = '\([^']*\)';\$/\1/p" "$repo/$version_file" 2>/dev/null || true)"
[[ -n "$expected_version" && "$expected_version" != *$'\n'* ]] || fail "no TEMPLATE_VERSION in $version_file"

# Only standalone smoke tests and their configuration, never the whole worktree (ADR 0044).
check_smoke_path() {
  local prefix="$repo/$1"
  while [[ -n "$prefix" ]]; do
    [[ ! -L "$prefix" ]] || fail "symlink in smoke input: $1"
    [[ "$prefix" == */* ]] || break
    prefix="${prefix%/*}"
  done
}

prepare_smoke_input() {
  local input seen_smoke=""
  check_smoke_path node_modules
  smoke_input="$(mktemp -d "${TMPDIR:-/tmp}/template-image-smoke.XXXXXXXX")"
  git -C "$repo" ls-files --cached --others --exclude-standard -z -- \
    package.json playwright.smoke.config.ts 'e2e/*.smoke.spec.ts' > "$smoke_input/files"
  while IFS= read -r -d '' input; do
    case "/$input/" in */.env*/*) continue ;; esac
    check_smoke_path "$input"
    [[ -e "$repo/$input" ]] || continue
    [[ -f "$repo/$input" ]] || fail "not a regular smoke file: $input"
    (cd "$repo" && cp --parents --no-dereference -- "$input" "$smoke_input/")
    case "$input" in e2e/*.smoke.spec.ts) seen_smoke=1 ;; esac
  done < "$smoke_input/files"
  rm -- "$smoke_input/files"
  [[ -f "$smoke_input/package.json" && -f "$smoke_input/playwright.smoke.config.ts" && -n "$seen_smoke" ]] \
    || fail "incomplete smoke input"
  mkdir -p "$smoke_input/node_modules"
}

uid="$(docker run --rm --entrypoint id "$image" -u)"
[[ "$uid" != "0" ]] || fail "image runs as root"
echo "✓ not as root (uid $uid)"

# The environment of the app: staging with valid, non-demo secrets. The API database does not exist (.invalid).
app_env=(
  -e APP_ENV=staging
  -e APP_ORIGIN=https://app.example.test
  -e AUTH_BASE_URL=https://app.example.test
  -e AUTH_SECRET="$secret"
  -e DATABASE_URL="postgres://api_user:${dbpass}@db.invalid:5432/app"
  -e AUTH_DATABASE_URL="postgres://auth_service:${dbpass}x@db.invalid:5432/app"
  -e SMTP_URL=smtp://mail.invalid:25
  -e CLIENT_IP_HEADER=x-forwarded-for
)

# Startup check (ADR 0049 point 3, spec achtergrondtaken AC-17): if the image cannot connect as app_jobs, the
# server does not start and the process stops with an error. In the foreground, bounded so that an image that starts
# anyway does not hang.
if startup_out="$(timeout --kill-after=10s 60 docker run --rm --name "${name}-zonder-jobs" "${app_env[@]}" \
  -e JOBS_DATABASE_URL="postgres://app_jobs:${jobspass}@db.invalid:5432/app" "$image" 2>&1)"; then
  fail "the image starts without a working jobs connection (startup check missing)"
fi
# Stopped for the right reason: the message of the startup check, without the address of the database (R-SEC-02).
grep -q 'opstartcontrole: geen verbinding als app_jobs\|startup check: no connection as app_jobs' <<<"$startup_out" \
  || fail "the image stopped without a jobs connection, but not with the message of the startup check"
! grep -q 'db.invalid' <<<"$startup_out" || fail "the stop message of the startup check names the address of the database"
echo "✓ without a jobs connection the image stops at startup"

# The image sets NODE_ENV=production, so APP_ENV local and test stop it (spec create-server, AC-16). The later
# -e APP_ENV overrides the staging one of app_env.
for refused_env in local test; do
  if refused_out="$(timeout --kill-after=10s 60 docker run --rm --name "${name}-app-env-${refused_env}" "${app_env[@]}" \
    -e APP_ENV="$refused_env" -e JOBS_DATABASE_URL="postgres://app_jobs:${jobspass}@db.invalid:5432/app" "$image" 2>&1)"; then
    fail "the image starts with APP_ENV=${refused_env}"
  fi
  grep -qF -- '- APP_ENV: local and test are refused when NODE_ENV is production' <<<"$refused_out" \
    || fail "the image stopped with APP_ENV=${refused_env}, but not with the message of the APP_ENV rule"
  echo "✓ with APP_ENV=${refused_env} the image stops at startup"
done

# The Postgres sidecar: the pinned image from db/docker/Dockerfile (which only adds pgTAP to it), role app_jobs as
# owner of an empty database. Every pull bounded, like the Playwright image below.
pg_image="$(sed -n 's/^FROM \(postgres:[^ ]*\)$/\1/p' "$repo/db/docker/Dockerfile")"
[[ -n "$pg_image" && "$pg_image" != *$'\n'* ]] || fail "no unambiguous Postgres image in db/docker/Dockerfile"
pg_pulled=""
for attempt in 1 2 3; do
  if timeout --kill-after=10s 300 docker pull --quiet "$pg_image" >/dev/null; then pg_pulled=1 && break; fi
  printf '✗ pulling the Postgres image: attempt %s of 3 failed or hung longer than 300 s.\n' "$attempt" >&2
done
[[ -n "$pg_pulled" ]] || fail "pulling the Postgres image failed after 3 attempts; run the job again later"
docker network create "$dbnet" >/dev/null
docker run -d --name "$dbname" --network "$dbnet" -e POSTGRES_USER=app_jobs -e POSTGRES_PASSWORD="$jobspass" \
  -e POSTGRES_DB=app "$pg_image" >/dev/null
# Via TCP: the temporary init server listens only on the socket (like the healthcheck in compose.yaml).
pg_ready=""
for _ in $(seq 1 30); do
  if docker exec "$dbname" pg_isready -h 127.0.0.1 -U app_jobs -d app >/dev/null 2>&1; then pg_ready=1 && break; fi
  sleep 1
done
[[ -n "$pg_ready" ]] || fail "the Postgres sidecar for app_jobs does not become ready"

# The API database does not exist (.invalid): readiness must then give 503, the process may not stop. The jobs fail
# per round (logged), the server keeps running.
docker run -d --name "$name" --network "$dbnet" -p "127.0.0.1:${port}:8080" "${app_env[@]}" \
  -e JOBS_DATABASE_URL="postgres://app_jobs:${jobspass}@${dbname}:5432/app" \
  "$image" >/dev/null

base="http://127.0.0.1:${port}"
for _ in $(seq 1 30); do
  curl -fsS "$base/api/health" >/dev/null 2>&1 && break
  sleep 1
done

status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

health="$(curl -fsS "$base/api/health")" || fail "GET /api/health fails"
[[ "$health" == *"\"version\":\"${expected_version}\""* ]] \
  || fail "GET /api/health does not show version ${expected_version} from $version_file: $health"
expected_health="{\"ok\":true,\"version\":\"${expected_version}\""
if [[ -n "${EXPECT_BUILD_SHA:-}" ]]; then
  expected_health+=",\"build\":\"${EXPECT_BUILD_SHA}\"}"
  [[ "$health" == "$expected_health" ]] || fail "GET /api/health does not show build ${EXPECT_BUILD_SHA}: $health"
  echo "✓ liveness 200, version ${expected_version}, build ${EXPECT_BUILD_SHA}"
else
  expected_health+="}"
  [[ "$health" == "$expected_health" ]] \
    || fail "GET /api/health is not ${expected_health} (build must be absent without EXPECT_BUILD_SHA): $health"
  echo "✓ liveness 200, version ${expected_version}, without build"
fi
[[ "$(status "$base/api/ready")" == "503" ]] || fail "GET /api/ready without a database does not give 503"
echo "✓ readiness 503 without a database"
headers="$(curl -fsS -D - -o /dev/null "$base/admin/accounts")" || fail "GET /admin/accounts fails"
grep -qi "^content-security-policy: default-src 'self'" <<<"$headers" || fail "SPA without CSP"
grep -qi '^cache-control: no-cache' <<<"$headers" || fail "index.html without cache-control: no-cache"
echo "✓ SPA with CSP on a screen route"
index="$(curl -fsS "$base/")" || fail "GET / fails"
asset="$(grep -o '/assets/[^"]*\.js' <<<"$index" | head -n 1 || true)"
[[ -n "$asset" ]] || fail "index.html refers to no script in /assets/"
asset_headers="$(curl -fsS -D - -o /dev/null "$base$asset")" || fail "GET $asset fails"
grep -qi 'immutable' <<<"$asset_headers" || fail "$asset without immutable cache"
echo "✓ asset $asset with immutable cache"
body="$(curl -s "$base/api/bestaat-niet")" || fail "GET /api/bestaat-niet fails"
grep -q '"code":"NOT_FOUND"' <<<"$body" || fail "unknown API route does not give NOT_FOUND: $body"
echo "✓ API error as { code, requestId }"
[[ "$(docker inspect -f '{{.Config.Env}}' "$image")" != *AUTH_SECRET* ]] || fail "AUTH_SECRET in the image"

# Browser smoke: the same Playwright image as ui:check (one source in compose.yaml; in the template a
# test keeps it equal to @playwright/test, the image is set by hand). An internal network (no internet) between smoke and app; the smoke
# reaches the app via the container name.
if [[ "${SMOKE_BROWSER:-}" == "1" ]]; then
  prepare_smoke_input
  [[ -d "$repo/node_modules/@playwright/test" ]] || fail "SMOKE_BROWSER=1 without node_modules: run pnpm install first"
  pw_image="$(sed -n 's/^ *image: \(mcr\.microsoft\.com\/playwright:[^ ]*\)$/\1/p' "$repo/compose.yaml")"
  [[ -n "$pw_image" && "$pw_image" != *$'\n'* ]] || fail "no unambiguous Playwright image in compose.yaml"
  # Every pull bounded (like scripts/runner.sh): a hanging registry would otherwise eat up the job timeout.
  pulled=""
  for attempt in 1 2 3; do
    if timeout --kill-after=10s 300 docker pull --quiet "$pw_image" >/dev/null; then pulled=1 && break; fi
    printf '✗ pulling the Playwright image: attempt %s of 3 failed or hung longer than 300 s.\n' "$attempt" >&2
  done
  [[ -n "$pulled" ]] || fail "pulling the Playwright image failed after 3 attempts; run the job again later"
  docker network create --internal "$net" >/dev/null
  docker network connect "$net" "$name"
  docker run --rm --network "$net" --shm-size 1gb --read-only --tmpfs /tmp --cap-drop ALL \
    --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" \
    -v "$smoke_input:/repo:ro" -v "$repo/node_modules:/repo/node_modules:ro" -w /repo \
    -e HOME=/tmp -e CI=true -e SMOKE_BASE_URL="http://${name}:8080" -e SMOKE_OUTPUT_DIR=/tmp/smoke \
    "$pw_image" node node_modules/@playwright/test/cli.js test --config playwright.smoke.config.ts \
    || fail "browser smoke of the production SPA fails"
  echo "✓ production SPA in the browser: / and /admin/accounts show the error screen, without a CSP violation, JS error, failed asset or unexpected console.error"
fi

docker stop -t 15 "$name" >/dev/null
code="$(docker inspect -f '{{.State.ExitCode}}' "$name")"
[[ "$code" == "0" ]] || fail "after SIGTERM exit code $code instead of 0"
echo "✓ stopped cleanly after SIGTERM"
