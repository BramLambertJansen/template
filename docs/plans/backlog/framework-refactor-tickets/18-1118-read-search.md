# 18 / #1118 — Read PR fields and search for reserved words

**Recipe first.** In the local role decision on e8077d70 the main session and reviewer both read the quoted PR
endpoint with the field `.mergeable_state`. A repository-scoped search for the word `merge` hits WS-04. Searching
for `pr:log` hits the log command guard. Quoting the endpoint alone does not solve those cases.

**Proof** in the corpus of `test/hooks/rolhek-lezen.test.ts` (AC-21) and `test/hooks/rolhek-zoekwaarde.test.ts`
(rolhek-herstel AC-1). Check a documented read form for both terms, including a quoted query with an ampersand.
Keep reviewer scope, role-specific endpoint lists and the prohibition on writes. If a recipe cannot express the
read, propose the narrow parsed read rule for owner review. Keep denials for mixed commands, expanded input,
additional repositories and mutations. Do not remove the raw guard.
