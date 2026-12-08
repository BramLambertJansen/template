# Local and CI database: official Postgres plus pgTAP and pg_prove.
# Renovate pins the digest; follow minor updates on purpose (security releases).
FROM postgres:19.0-bookworm@sha256:f8b826440669ad283328d2ac8326682539eddd91867904ad5abf4ec19269d241
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17-pgtap libtap-parser-sourcehandler-pgtap-perl \
 && rm -rf /var/lib/apt/lists/*
