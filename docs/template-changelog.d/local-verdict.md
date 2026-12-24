---
soort: gewijzigd
---

- `pnpm pr:merge` lands a PR only when the stop hook of the agent `reviewer` recorded an approval of exactly the head
  (spec reviewer-verdict). The report ends with a line `Verdict: …`; the record is in
  `<git common dir>/werkstraat/verdicts/`. It stops mistakes, not a forged record. Only a docs-only PR from a clone where the
  hooks never ran still lands without a record, with a printed notice.
- The role gate refuses starting `werkstraat.mjs subagent-stop` by hand.

### Bij een update

- An open branch that was reviewed before has no record: start a new session in its worktree, make the review package
  again and have the head reviewed once more, or the owner lands it.
