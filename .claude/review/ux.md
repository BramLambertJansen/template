# UX checklist

The reviewer walks this list for every screen that the diff changes. Read the overview picture of each screen (375 and 1280 px, light and dark); without: "UX zonder screenshots: alleen op code getoetst". Does its entry in `e2e/screens.ts` show real data? Is a state without a check that matters? Per screen:

1. Hierarchy: one main heading, clear primary action.
2. Rhythm: only scale spacings, equal for equal relations.
3. Consistency: same purpose, same component as existing screens. Compare the table of parts under `## Evidence` in the PR (reused, adapted, new) with the imports and the local components of the finished screen: a part that is missing in it or has the wrong source is a finding. No table for a new screen or part, or you did not get it: a finding. A new component: read its `@purpose` line and those of its neighbors (Grep in `src/web/ui` and `src/core/web/ui`). Is the line right, and could a neighbor have done it? Does another screen in `src/web/features` have the same (Grep)? An own component: is the reason in its row of `docs/design/style-book.md` true, and is the nearest existing one really not enough? Two components that did the same before this PR: report them, they do not block it.
4. States: empty, loading, error visible (`AsyncView`). Nothing depends on colour, dragging, hovering or motion alone.
5. Touch targets ≥ 44 px.
6. Focus: visible ring, logical order.
7. Text: from `src/web/copy/ui.ts`, word list, no truncation at 375 px; catalogue examples exempt.
8. Reference: every token and component matches the design document if it exists, and the character, do and don't of `docs/design/style-book.md`; deviations under "Deliberately left out".

Blocking: a broken rule or spec (44 px, focus, state, contrast), unexplained deviation; else minor.
