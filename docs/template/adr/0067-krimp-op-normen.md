# 0067 — Shrink control on norms instead of bytes

Status: accepted

Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes [0065](0065-grenzen-als-meting.md) point 6; the rest of 0065 still applies.

## Context

0065 point 6 makes `check-docs` red if a binding document shrinks by more than 20 % (and at least 1 KB), unless a
Markdown file in the diff has a heading `Normeninventaris`. The review of main on 2 November 2026 found that this control
does not catch the loss that caused it (#417, 27 norms gone):

- every inventory in every Markdown file counts, even one line in a loose scratch file, `alles → geschrapt: .` or a heading in a
  code block of a fixture;
- the threshold counts bytes: 20 % of the rulebook is about 39 norms, and dropping a norm while just as much text is added
  elsewhere never stands out;
- nobody looks at the list: the reviewer reads §8 according to his reading path, and checklist and PR template do not mention the inventory.

An R-id is the unit of a norm. It can be counted exactly, and the work then grows with the number of dropped norms, not with
the size of the rulebook.

## Decision

1. **Every R-id that disappears is on a fixed list.** An R-id that is defined in `docs/framework.md` on the merge base
   and no longer in the PR is in `docs/normen-vervallen.md` as `R-id → nieuwe R-id` (moved or merged) or
   `R-id → geschrapt: <reden>`. That applies to every disappeared R-id, regardless of the size of the PR. The list only grows,
   is a protected path, and an R-id is never reused; a later renumbering or dropping follows the chain.
   A definition counts only in one fixed pattern, outside code blocks and comments.
2. **Only that list counts, and only real lines.** An inventory in another file no longer counts. A line for an
   R-id that still exists, a reference to an R-id that does not exist, and text in a code block are an error.
3. **The byte threshold stays** for all binding documents, the rulebook too, for norms without an R-id. The inventory is
   on the same list, under a heading per document.
4. **The reviewer checks the list and every changed norm.** `check-docs` reports every R-id whose text changed; the
   review checklist and the reviewer agent ask whether that norm has not been hollowed out, whether a moved norm really sits with the new R-id
   and whether the reason for dropping is acceptable.

## Alternatives

- **The inventory in the PR text:** cannot be read locally, so a different result locally and in CI. Rejected.
- **Only make the byte inventory stricter** (fixed place, no code blocks): still does not catch a dropped norm without net shrinkage.
  Rejected.
- **Also count R-ids in the other binding documents:** those repeat R-ids but do not define them; a reference that
  disappears is not a lost norm. Rejected.

## Consequences

- Every dropped norm leaves a trace with a reason; together with R-DOC-07 that is also the history of the rulebook.
- A PR that moves or renumbers norms gets more lines on the list; that is intended.
