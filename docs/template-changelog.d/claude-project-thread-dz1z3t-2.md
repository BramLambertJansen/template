---
kind: fixed
---

- Node 26.15.1 (`mise.toml`, `Dockerfile`, `compose.yaml`): Node 26.15.0 could stand still at the end of a process,
  which kept test jobs busy until their time limit (`test/scripts/node-exit-hang.test.ts`).

### When updating

- After the update the toolchain preflight asks for Node 26.15.1: run `scripts/bootstrap.sh`, in the cloud
  `bash scripts/cloud-setup.sh`.
