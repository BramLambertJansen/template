# 18 / #1104 — Keep unrelated staged files out of a commit

**Recipe** in `docs/operations/recepten.md`, next to the commit row. A previous contributor can leave files staged
after a failed check. Explain how to inspect the index before staging and verify the whole staged diff against the
intended change immediately before signing. Stop on unrelated work and preserve it.

**Proof** in a disposable repository. Stage A as the first contributor, then prepare B. The recipe must reveal A
even when the second contributor only adds B. Check the clean case and a partially staged file. Keep the existing
cloud signing form and run the recipe checks.
