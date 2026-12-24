# 76: Before the push: the checks that CI will turn red

**What to build:** one command that runs, for the files that changed, the checks that today pass locally and fail in CI. A command and not a skill: input and answer are fixed (P15).

**Blocked by:** None

**Lands:** the owner (`scripts/**`, `lefthook.yml` if the pre-push changes)

**Status:** built, the owner lands it (spec push-gate-by-path)

**Source:** D39 (`preflight`); superpowers `verification-before-completion`; lessons #1659 and #1577; ticket 12; ADR 0118

- [x] First count: which red CI jobs of the last 50 PRs could the pre-push have caught? Only those checks come in, with the count in the PR
- [x] At least #1659 (a new test file without a class in `.kit/starter.json`) and #1577 (a string that a conversion fixture keeps) are red before the push; a test per case on the old state
- [x] It extends `gate:push`; no second command beside it. `pr:preflight` keeps answering who lands
- [x] The pre-push does not get clearly slower: time before and after in the PR
- [x] ADR 0118 accepts today that the pre-push misses what the import graph does not show. The PR revises it
