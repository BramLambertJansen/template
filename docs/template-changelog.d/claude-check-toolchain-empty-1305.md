---
soort: opgelost
---

- `pnpm check:toolchain` now fails with exit 2 on an empty Node release list or an npm `time` without a stable
  version, instead of reporting green (spec `toolchain-bewaking` AC-8, `scripts/kit/check-toolchain.mjs`, #1305).
