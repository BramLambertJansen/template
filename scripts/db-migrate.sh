#!/usr/bin/env bash
# Migrations as app_migrator (ADR 0042), the only path to dbmate. Reads MIGRATOR_DATABASE_URL from the given
# env file (default .env.local), unless it is exported; the value never goes into src/ (framework §6).
# scripts/db/migrate.mjs refuses a database that is not local or test and then starts dbmate itself (spec
# production-database-guard): only up, migrate and status reach another one, after a person confirms.
# Usage: scripts/db-migrate.sh [env-bestand] [dbmate-commando, standaard: up]
set -euo pipefail
cd "$(dirname "$0")/.."

env_file="${1:-.env.local}"
command="${2:-up}"
exec mise exec -- node scripts/db/migrate.mjs "$env_file" "$command"
