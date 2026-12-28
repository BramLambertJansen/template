# Local and CI database: official Postgres plus pgTAP and pg_prove.
# Renovate pins the digest; follow minor updates on purpose (security releases). This patch is also the minimum for staging and
# production (R-PROV-05).
FROM postgres:19.0-bookworm@sha256:4883da92f5782327992f60b6ce96c4f20040c73bad8486cf8c40f9ed4c0b578b
# Server, client and pgTAP are exact (R-DB-18): a new pgTAP build can ask for a newer server, and apt then upgrades it past the
# tag above. PG_VERSION is the exact package version of the image. pgTAP 1.3.4-2 needs a server from 17.12 on; if apt no longer
# offers it, the build stops here: take the newest one that fits the tag.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      "postgresql-17=$PG_VERSION" "postgresql-client-17=$PG_VERSION" \
      postgresql-17-pgtap=1.3.4-2.pgdg12+1 libtap-parser-sourcehandler-pgtap-perl \
 && rm -rf /var/lib/apt/lists/*
