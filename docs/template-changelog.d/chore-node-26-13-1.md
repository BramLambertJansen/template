---
soort: gewijzigd
---

- Node 26.13.1 (LTS) in `mise.toml`, de Dockerfile en `compose.yaml`. Dit vervangt Renovate-PR #1041, waarin het
  Node-image niet meekwam omdat het toen nog geen 7 dagen oud was.

### Bij een update

- Na de update vraagt de toolchain-voorcontrole om Node 26.13.1 (dit vervangt de stap naar 26.13.0 uit dezelfde
  release): draai `scripts/bootstrap.sh`, in de cloud `bash scripts/cloud-setup.sh`.
