---
kind: added
---

- `pnpm ratchet` refuses a tracked file or directory name that the sandbox hides: `secret` anywhere in it, or `.env` and `.env.<x>`, in any case and at any depth; only `.env.example` in the root passes (channel `hidden-names`, `scripts/kit/hidden-names.mjs`, lesson #1786). Such a name made bringing in main and pushing fail.

### When updating

- Rename a tracked file or directory of the app with `secret` in its name, or named `.env` or `.env.<x>` (other than `.env.example` in the root): `pnpm ratchet` is red on it, and it cannot go into the baseline.
- An app that adds a read refusal to `.claude/settings.json`, for example for a new top-level directory, adds a sample path to `test/rails/hidden-names.test.ts`.
