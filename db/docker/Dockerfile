# Local and CI database: official Postgres plus pgTAP and pg_prove.
# Renovate pins the digest; follow minor updates on purpose (security releases). This patch is also the minimum for staging and
# production (R-PROV-05).
FROM postgres:17.12-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8
# The pgTAP package can ask for a newer server, and apt then upgrades it past the tag above (R-DB-18). PG_VERSION is the exact
# package version of the image. With it such a build stops here: raise the tag and the digest.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      "postgresql-17=$PG_VERSION" "postgresql-client-17=$PG_VERSION" \
      postgresql-17-pgtap libtap-parser-sourcehandler-pgtap-perl \
 && rm -rf /var/lib/apt/lists/*
