#!/usr/bin/env bash
# Migrations as app_migrator (ADR 0042), the only path to dbmate. Reads MIGRATOR_DATABASE_URL from the given
# env file (default .env.local); the value never goes into src/ (framework §6).
# Usage: scripts/db-migrate.sh [env-bestand] [dbmate-commando, standaard: up]
set -euo pipefail
cd "$(dirname "$0")/.."

env_file="${1:-.env.local}"
command="${2:-up}"
[[ -f "$env_file" ]] || { echo "✗ $env_file is missing (pnpm dev creates it from .env.example)" >&2; exit 1; }

exec mise exec -- dbmate --env-file "$env_file" --env MIGRATOR_DATABASE_URL --migrations-dir db/migrations \
  --no-dump-schema --wait "$command"
