---
soort: toegevoegd
---

- Every refusal of the role gate now carries one rule id from a closed list (`rails/hooks/lib/refusal-rules.mjs`, spec
  `docs/template/specs/refusal-rule-id.md`). The role gate appends one `Refusal` line per deny reason to the metrics file of
  the session: `{t,e,s,b,a,k,r}`, only the rule id and the key, never text or content; an internal error records
  `internal-error`. Refusal messages, verdicts and exit codes do not change, a failed record changes no verdict, and
  `pnpm meting` skips the lines. Counting refusals per rule follows in a later change.
