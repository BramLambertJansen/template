---
soort: gewijzigd
---

- `pnpm pr:create` takes `--draft` as its last word and opens a draft; `pr:create` and `pr:reply` accept title, body and answer
  files directly in the ignored directory `.pr-text/`, so `pr:verify` no longer refuses the worktree because of them (spec
  github-route, AC-23 and AC-24).
- The startup hook of a cloud session completes the git history of a shallow clone (spec cloud-toolchain-zelfherstel, AC-14).

### Bij een update

- Take the line `.pr-text/` of `.gitignore` along; without it the files show in `git status` as before.
