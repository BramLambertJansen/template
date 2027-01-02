---
status: approved # piece 20 of docs/plans/backlog/design-track.md
namespace: loading-and-messages
---

# Loading in the shape of what comes, and messages that slide

## Goal

While a list loads you see gray rows in its own shape, and nothing jumps when the data comes. A message slides in and out, and a line in it shows how long it still stays. Piece 20 of [the design track](../../plans/backlog/design-track.md), points 8 and 11 of the owner.
Route: ultra (a rule goes into the skill `design`). The owner lands it.

Chosen by the owner on the plan card (31 December 2026): an error message stays until it is closed (with one exception, also by the owner: a fourth error pushes out the oldest, OV-1), a success message leaves after 5 seconds; the account list and the file list load in their own shape, other screens get a few general lines; no "Undo" button in a message.

## Roles and who sees what

Everyone who waits for data or gets a message. No new role or permission. A developer of an app changes the look with tokens in `src/web/styles/theme.css`.

## Data changes (with grants)

n/a — components, styles and a skill; no data is stored, and no action that changes data is added or changed.

## Routes and error codes

n/a — no route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/web/ui/table.tsx`, `src/core/web/ui/list.tsx` and `src/core/web/ui/card.tsx` — the skeleton is built from these parts, so it follows their tokens.
- `src/core/web/ui/toast.tsx` — `useCountdowns` stays the only clock.
- `src/core/web/ui/meter.tsx` — a bar whose width comes from a value, and its look in high contrast mode.
- `e2e/tabs-and-row-actions-template.spec.ts` — a browser test that stays in the template, with a harness for states no example shows.

## Reuse and UX

One new component, `Skeleton`, and one new option on `AsyncView`. `useToast` keeps its three functions.

### Skeleton

New in `src/core/web/ui/skeleton.tsx`, exported through `src/web/ui/kit.ts`. The nearest component is `AsyncView`: it knows when something loads, but shows only a word.

```ts
export type SkeletonProps =
  | { readonly shape?: 'lines' | 'list' | 'card'; readonly rows?: number } // default 'lines', 3 rows
  | { readonly shape: 'table'; readonly columns: number; readonly rows?: number; readonly cards?: boolean; readonly values?: number };

// AsyncView
readonly skeleton?: ReactNode; // default <Skeleton />
```

- **Only a picture.** `Skeleton` is `aria-hidden` and holds nothing that can have the focus. When it shows and what a screen reader hears is the work of `AsyncView`; that is why the option takes a node: an app can pass a shape of its own.
- **Table.** The same `TableHeader`, `TableRow`, `TableHead` and `TableCell` as a real table, in the frame of `Table` without its region, name and tab stop (the classes of the frame stand in one place). So the height of heading and rows, padding, border and corners follow the `--table-*` and `--card-*` tokens by themselves.
  The content of a cell is at least as high as a control (`min-h-control`): in a compact table the buttons decide the height of a row, not `--table-row-height`.
  `columns` counts every column, also those for ticks and actions. The columns are equally wide, and the heading shows bars, no words: the real widths depend on the data, so words would move sideways when it comes. It never scrolls sideways. On a phone it is cards, as the real table; `cards` and `values` stand in [ui-data-display](ui-data-display.md), "Cards on the phone".
- **List.** `List` and `ListItem` with a round, two lines and a short bar at the end. The round is 36px, the default `Avatar`, not the 44px of the design: then a row is as high as a real one with a title and a description.
- **Card.** One `Card` with a title bar and `rows` lines. **Lines:** `rows` lines without a frame.
- **Bars** have widths that differ per row in a fixed pattern (no chance, so every render is the same). They breathe together from opacity 1 to 0.6 and back. With less motion the bars get no animation at all: the global rule only shortens one, and an endless animation of 0.01 ms flickers.
- **The color is stronger than in the design.** `--secondary` has a contrast of only 1.06 with the page in light, and the general lines lie right on the page. The default mixes in a fifth of `--muted-foreground`; the faint end goes from 0.45 to 0.6, as at 0.45 the light page has only 1.16. Computed with the formula of `test/ui/oklch-contrast.ts`:

  | Contrast of a bar with | light page | light card | dark page | dark card |
  |---|---|---|---|---|
  | full | 1.42 | 1.67 | 2.17 | 1.89 |
  | faintest (0.6) | 1.23 | 1.34 | 1.51 | 1.43 |

- High contrast mode drops backgrounds: there a bar is `GrayText`. When the user asks for more contrast (`prefers-contrast: more`) a bar has `--muted-foreground`: the word "Loading…" is no longer visible, so the bars must be.

| Token (`skeleton`, 4 of at most 6) | Default | Meaning |
|---|---|---|
| `--skeleton-color` | `color-mix(in oklab, var(--muted-foreground) 20%, var(--secondary))` | color of a bar |
| `--skeleton-radius` | `calc(var(--radius) * 999)` | corners of a bar; the round of a list stays round |
| `--skeleton-delay` | `300ms` | how long nothing shows; `0ms` shows it at once |
| `--skeleton-duration` | `1600ms` | one breath from full to faint; `0ms` stands still |

### AsyncView while loading

One wrapper with two children: `<p role="status" class="sr-only">` with the existing text `loading`, and the skeleton.

- **The delay is CSS**, an animation on the wrapper: until `--skeleton-delay` it is `visibility: hidden`, then it fades in over `--motion-normal` with `--motion-ease-standard`. No timer in script. While hidden it takes its room, so nothing moves when it appears. "Visible" in the criteria means `visibility`, not opacity.
- **No minimum time.** It would hold back data that is there. An answer just after the delay finds the skeleton still almost transparent, because of the fade, so there is no flash either.
- **Heard once.** The status stands inside the wrapper, so with a fast answer a screen reader hears nothing, and otherwise "Loading…" one time per load: the element and its text do not change while it loads. Trying again after an error is a new load. Whether a screen reader speaks a status that becomes visible with its text in it is checked by hand; the fallback stands in the test plan.
- **No `aria-busy`**, unlike the design: everything in the skeleton is hidden from a screen reader, so it would say nothing, and around the status it can silence it.
- With data present nothing changes: a refetch, the next page, `refresh` and the "Loading…" of `PagedView` stay as they are.
- **The own account page** has two loads after each other, the user and the sessions. Today those are two `AsyncView`s in each other; that would be heard twice and start the delay twice. They become one `AsyncView` in the same place, so its element stays: it gets `sessions` only while `me` has data and `sessions` is pending, otherwise `me`. A failed request for the sessions therefore keeps its error inside the Sessions section, as today, and the other sections show.

| Screen | Skeleton |
|---|---|
| Accounts | table, 6 columns, 4 values on a card |
| Files | table, the columns plus one for the actions; on a card the columns less the title |
| A page made by `pnpm new:resource` | table, `columns.length` |
| Own account, screens of an app, the examples of the catalogue | the default, three lines |

### Messages

- **One clock.** The countdown in `useCountdowns` stays the clock and decides when a message leaves. The line has no time of its own: on every frame it gets from that countdown which part is left, as `--toast-left` (1 to 0) on its element.
  An animation in CSS would be a second clock, and the global rule for less motion ends every CSS animation at once. In a background tab there are no frames, but the countdown runs on as today; the first frame afterwards shows the right length.
- **Frames only while a countdown runs.** One loop in `useCountdowns` starts where a countdown starts and ends where the last one stops. When a pause begins, each line is set once to what is left. So there is no loop during a pause, with only error messages, without messages or after the provider is gone.
- **The line**, only in a success message: `aria-hidden`, 20px from both sides and 6px from the bottom (in steps of `--density-space`), inside the padding that is there, so the message keeps its size. Track `--secondary`, fill `--toast-line-color`. The width shrinks, not a scale, so the ends stay round and it runs the right way in right-to-left.
- **In:** from below, over its own height plus 24px, in `--toast-enter-duration` with `--motion-ease-out`. **Out:** the same way back in `--motion-normal` with `cubic-bezier(0.4, 0, 1, 1)`, and it keeps that last state until it is removed. The 5 seconds start when the message appears, so sliding in counts.
- **It also fades**, in from opacity 0 and out to 0, unlike the design. Above a bar at the bottom of a phone the way down ends over that bar, not outside the window; without the fade the message would be cut off there. One behavior everywhere.
- **Leaving.** The message gets `inert` and `data-leaving`: from that moment it takes no click or focus, holds no countdown and does not count for the maximum. In the layout effect of that change the kit reads how long the animations that really run on the element take (`getAnimations()`, `endTime`). Is there none, or is that 0, then it removes the message in the same effect, without a timer; otherwise with one timer of that length.
  It waits for no event of an animation, so a message cannot get stuck in a hidden tab, with less motion, with a duration of zero or in jsdom, and tests that expect a message gone at 5000 ms stay true. The timer is cleared when the provider unmounts and by `clear()`.
- **The maximum of three** follows the owner's choice: an error never makes room for a success. When a message comes, first the oldest error goes if there are more than three errors (the exception of OV-1). Then, while there are more than three messages, the oldest success goes, but never the message that just came. So a success beside three errors makes four, and that is the most. What is pushed out goes at once, without sliding.
- **`clear()`** removes everything at once, also what is leaving: the messages were for another user.
- **Pausing** stays exactly as today: the mouse on a message, the focus in it, or a tap on it pauses every countdown.
- **Focus.** When the focus enters the messages from outside, the kit remembers where it was. It goes back there in two cases: the message was closed with the keyboard (Enter or Space on the close button), or it was pushed out by the maximum with the focus in it. After a mouse click or a tap the kit moves no focus. If the element is gone, it is as today.
- **Less motion:** nothing slides, fades or breathes. The line stands in five steps: its length is rounded up to a fifth, in CSS.
- High contrast mode: the fill of the line is `CanvasText`, the track has no color.

| Token (`toast`, 6 of 6, three new) | Default | Meaning |
|---|---|---|
| `--toast-line-height` | `3px` | thickness of the line; `0px` = no line, the clock still runs |
| `--toast-line-color` | `var(--primary)` | color of the line |
| `--toast-enter-duration` | `340ms` | sliding in; `0ms` = there at once |

Sliding out follows `--motion-normal`; `0ms` there removes the message at once. The new styles are utilities in `src/core/web/styles/index.css`. The 5 seconds stay a fixed number in the kit, not a look.

### Text

No new text. `loading` ("Loading…", "Laden…") stays, now only for a screen reader.

### The rule in the skill `design`

`.claude/skills/design/SKILL.md`, in step 5, directly before the line "Tabs switch parts of one page, …", literally:

```text
- A list, table or card that loads shows its own shape (`skeleton` of `AsyncView`).
```

Not as the last line: tabs-and-row-actions/AC-39 holds that step 5 ends with its four rules. 84 bytes; the skill has 119 left, so the limit of 6656 stays and nothing else in it changes. The second half of the agreed rule, a button at work, is already in the last line of the step.

### States

| State | Behaviour |
|---|---|
| Loading | above |
| Empty, error, stale, refetch | as today |
| Dark, app theme | through the tokens; messages follow the document, as today |
| Text at 200 % | a skeleton grows with the sizes of its parts; a message wraps, the line stays below its text |
| Touch | as today |
| Print | messages are hidden, as today |
| Route change | messages stay and count on; a leaving one goes on leaving |

### Parts

| Part | Origin |
|---|---|
| `Skeleton` | new; nearest `AsyncView`, its lack stands above |
| `AsyncView`, `ToastProvider` | adjusted |
| `Table`, `List`, `Card` and their parts | reused; `Table` shares the classes of its frame |

## Acceptance criteria

Browser criteria measure with motion allowed, unless the criterion says otherwise.

**Skeleton**

- **loading-and-messages/AC-1** — Given each shape with `rows`, then it draws that number of rows (lines in a card), and a table also a heading and in every row `columns` cells; without props it draws three lines. Test: `src/core/web/ui/skeleton.test.tsx`
- **loading-and-messages/AC-2** — Given each shape, then the whole is `aria-hidden` and holds no element that can have the focus. Test: `src/core/web/ui/skeleton.test.tsx`
- **loading-and-messages/AC-3** — Given the account list at 375 px (cards, with values that fit on one line) and at 1280 px, when the data comes, then the top, left and width of the frame, at 1280 px the height of the heading, and the top and height of the first three rows differ by at most 1px from those of the skeleton, and nothing above the list moves. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-4** — The same as AC-3 for the file list. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-6** — Given `--table-row-height: 3rem`, then the rows of the skeleton and those of the account list, which have a button, are equally high, to 1px. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-7** — Given a real `List` of three items with an `Avatar`, a title and a description, then the skeleton of a list has the same frame and row heights, to 1px. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-8** — Given a table skeleton, then an app that sets `--table-row-height: 6rem`, `--card-radius` and `--card-border-width` gets those in the skeleton too. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-9** — Given each shape at 320 px with text at 200 %, then neither it nor the page scrolls sideways. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-10** — Given reduced motion, then the bars stand still at full opacity. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-11** — Given high contrast mode, then the bars differ in color from the background. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-12** — Given `prefers-contrast: more`, then a bar has the color `--muted-foreground`. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-13** — Given the default look, light and dark, then `--skeleton-color` has a contrast of at least 1.25:1 with `--background` and with `--card`. Test: `test/ui/owner-look-template.test.ts`
- **loading-and-messages/AC-14** — Given the default look, light and dark, then a bar at its faintest, with the opacity that the keyframes in `index.css` name, has a contrast of at least 1.2:1 with `--background` and with `--card`. Test: `test/ui/owner-look-template.test.ts`
- **loading-and-messages/AC-15** — Given an app that sets the four `--skeleton-*` tokens, then color, corners, delay and duration follow; with `--skeleton-duration: 0ms` the bars stand still at full opacity. Test: `e2e/loading-and-messages-template.spec.ts`

**AsyncView**

- **loading-and-messages/AC-16** — Given a first load, then until 300 ms the wrapper has `visibility: hidden` and the status cannot be found by its role, and after it the wrapper is visible and the status can be found; the wrapper has the same place and size before and after. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-17** — Given an answer within the delay, then the wrapper had `visibility: visible` in no frame. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-18** — Given the skeleton 10 ms after the delay, then it is visible with an opacity above 0 and below 0.2; with reduced motion the opacity is then 1, and before 300 ms it is still hidden. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-19** — Given `--skeleton-delay: 0ms`, then the wrapper is visible in the first frame. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-20** — Given a load during which the parent renders again, then there is one `role="status"` with exactly the text `loading`, and it stays the same element. Test: `src/core/web/ui/async-view-skeleton.test.tsx`
- **loading-and-messages/AC-21** — Given no `skeleton`, then three lines show; given one, then that node and no lines. Test: `src/core/web/ui/async-view-skeleton.test.tsx`
- **loading-and-messages/AC-22** — Given data that is refetched, or a next page that loads, then no skeleton shows and the content stays mounted. Test: `src/core/web/ui/async-view-skeleton.test.tsx`
- **loading-and-messages/AC-23** — Given the own account page, when the user has come and the sessions not yet, then the loading status is the same element as before. Test: `src/core/web/account/own-account/account-page.test.tsx`
- **loading-and-messages/AC-24** — Given the own account page, when the request for the sessions fails, then the sections for name, password and email show, and the only error stands inside the Sessions section, with a button to try again. Test: `src/core/web/account/own-account/account-page.test.tsx`
- **loading-and-messages/AC-25** — Given the account list that loads, then its skeleton has as many columns as the table that follows. Test: `src/core/web/account/accounts/accounts-skeleton.test.tsx`
- **loading-and-messages/AC-26** — Given the file list that loads, then its skeleton has as many columns as the table that follows. Test: `src/web/features/files/files-page.test.tsx`
- **loading-and-messages/AC-27** — Given a page made by `pnpm new:resource`, then its `AsyncView` gets a table skeleton with `columns.length`. Test: `test/rails/new-resource-list.test.ts`

**The clock and the line**

- **loading-and-messages/AC-28** — Given a success message, then `--toast-left` is 1 at the start, 0.4 after 3000 ms (to one frame) and at most one frame above 0 when it leaves at 5000 ms. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-29** — Given ten pauses of different length, by hover and by focus, then the line stands still in each of them at exactly the part of the time that is left, and the message leaves after 5000 ms of running time in all. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-30** — Given two success messages, when one is pointed at, then both lines stand still; a message that comes meanwhile keeps a full line until the pause ends. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-31** — Given that no frame is drawn (a background tab), then the message still leaves at 5000 ms; when frames come back after 3000 ms, the first one sets the line to 0.4. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-32** — Given a running countdown, then the kit asks for frames; during a pause, with only an error message, after the last success message has left, and after the provider is unmounted, it asks for none and none is left waiting. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-33** — Given an error message, then it has no line, and it is still there after ten minutes. Test: `src/core/web/ui/toast-line.test.tsx`
- **loading-and-messages/AC-34** — Given a success message in the default look, then the line is 3px high, 20px from both sides and 6px from the bottom, and lies over neither the text nor the button, also at 320 px with text at 200 %. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-35** — Given `dir="rtl"`, then the line stays at the right side and shrinks towards it. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-36** — Given reduced motion, then the line has only the lengths 5, 4, 3, 2 and 1 fifth, one after the other, and the message leaves after 5 seconds. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-37** — Given high contrast mode, then the fill of the line differs in color from the message. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-38** — Given the default look, light and dark, then `--toast-line-color` has a contrast of at least 3:1 with `--popover` and with `--secondary`. Test: `test/ui/contrast.test.ts`
- **loading-and-messages/AC-39** — The same as AC-38 for every theme of the app. Test: `test/ui/contrast-themes.test.ts`

**Sliding and leaving**

- **loading-and-messages/AC-40** — Given a new message, then it starts its own height plus 24px below its place with opacity 0, ends in its place with opacity 1, and the page gets no scrollbar. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-41** — Given a message that is closed, then it slides down over the same distance to opacity 0, is not seen in its old place again, and is then gone from the page. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-42** — Given a phone with a bar at the bottom of the window, when a message above it is closed, then its opacity is 0 at the end of its way, over the bar. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-43** — Given reduced motion, when a message comes, then it is in its place with opacity 1 in the next frame; when it is closed, it is gone within 100 ms. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-44** — Given an element that reports a running animation of 200 ms, when the message leaves, then it is gone after 200 ms although no animation event ever comes. Test: `src/core/web/ui/toast-leave.test.tsx`
- **loading-and-messages/AC-45** — Given an element without `getAnimations`, with no running animation, or with one of 0 ms, when the message leaves, then it is gone in the same effect, without any timer having run. Test: `src/core/web/ui/toast-leave.test.tsx`
- **loading-and-messages/AC-46** — Given a message that is leaving, then it is `inert`, pauses no countdown and does not count for the maximum. Test: `src/core/web/ui/toast-leave.test.tsx`
- **loading-and-messages/AC-47** — Given a leaving message and others, when `clear()` is called, then all are gone at once and no timer is left. Test: `src/core/web/ui/toast-leave.test.tsx`
- **loading-and-messages/AC-48** — Given a leaving message, when the provider is unmounted, then no timer is left. Test: `src/core/web/ui/toast-leave.test.tsx`
- **loading-and-messages/AC-49** — Given an app that sets `--toast-line-height: 0px`, `--toast-enter-duration: 0ms` and `--motion-normal: 0ms`, then a success message has no line, is in place in the first frame, leaves after 5 seconds and is gone within 100 ms. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-50** — Given an app that sets `--toast-line-color` and another `--toast-line-height`, then the line has them. Test: `e2e/loading-and-messages-template.spec.ts`

**Maximum and focus**

- **loading-and-messages/AC-51** — Given an error, then a success, then another success, when a fourth message comes, then the first success is gone and the error stays. Test: `src/core/web/ui/toast-maximum.test.tsx`
- **loading-and-messages/AC-52** — Given three errors, when a success comes, then all four show; when a second success comes, then only the first success is gone. Test: `src/core/web/ui/toast-maximum.test.tsx`
- **loading-and-messages/AC-53** — Given three errors, when a fourth comes, then only the oldest error is gone; with a success beside the three, that one goes too. Test: `src/core/web/ui/toast-maximum.test.tsx`
- **loading-and-messages/AC-54** — Given the focus on a button of the page and then on the close button of a message, when it is closed with Enter or with Space, then the focus is on the button of the page, also when the focus went through another message first. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-55** — Given the focus in a field of the page, when a message is closed with a mouse click, then the kit gives the focus to no element: it is where the browser leaves it. Test: `e2e/loading-and-messages-template.spec.ts`
- **loading-and-messages/AC-56** — Given the focus inside a message that is pushed out by the maximum, then the focus goes back to where it came from. Test: `src/core/web/ui/toast-maximum.test.tsx`
- **loading-and-messages/AC-57** — Given the four shapes and a success and an error message, in light and in dark, then `scanAxe` finds nothing and no CSP violation is reported. Test: `e2e/loading-and-messages-template.spec.ts`

**The skill**

- **loading-and-messages/AC-5** — Given the skill `design`, then step 5 holds the line above, literally, and the skill is at most 6656 bytes. Test: `test/rails/design-skill.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| More or fewer rows come than the skeleton had | the rows that were there stay in place; what stands below the list moves once. Pass `rows` where the number is known | n/a |
| The list that comes is longer than the window, in a browser whose scrollbar takes room | the page gets narrower once by the width of the scrollbar, as today. Keeping that room free would move short lists and fast answers, where nothing moves now | n/a |
| A compact table without buttons in its rows | its rows are lower than those of the skeleton, which count on a button | n/a |
| A list whose items have only a title, or large buttons | its rows are lower or higher than those of the skeleton, so the second and third row move a little | n/a |
| An empty list or an error comes | the skeleton makes way for a smaller block | n/a |
| No network at the first load | the skeleton stays, with the offline notice of the shell, as the word did | n/a |
| "Try again" for sessions that failed, on the own account page | the whole page loads again, and what was typed in the other sections is lost, as today | n/a |
| A component with an `AsyncView` that is mounted again | a new load, heard again | n/a |
| A message that comes while its place is under a still pointer | it pauses, as the pointer is on it | n/a |
| A message in the middle goes | those above it move down at once, after it has slid out | n/a |
| A dialog is open | messages stay behind it, as today | n/a |
| The element the focus came from is gone, or cannot take the focus | the focus is not moved, as today | n/a |
| The user goes to another window while the focus is in a message, and comes back | the kit still knows where the focus came from (AC-54, AC-56 in `src/core/web/ui/toast-maximum.test.tsx`) | n/a |
| The time of a success ends, or a push-out comes after the page moved the focus itself, while another window has the focus | the kit moves no focus (AC-56 in `src/core/web/ui/toast-maximum.test.tsx`) | n/a |
| A helper program clicks the close button without the focus on it | the kit moves no focus (AC-55 in `src/core/web/ui/toast-maximum.test.tsx`) | n/a |
| A theme with a very small `--density-space` | the line can touch the close button; `--toast-line-height: 0px` takes it away | n/a |
| A browser without `round()` in CSS | with reduced motion the line runs smoothly instead of in steps | n/a |

## Also affects

- **Screens:** the account list, the file list, the own account page, the catalogue; every `AsyncView` of an app shows lines instead of the word, and every message slides, without a change.
- **Existing tests that change, because the look or a fixed list changes:**
  - `test/ui/fixtures/default-look.txt`, recorded anew with the command in `test/ui/default-look.ts`; the reviewer reads the diff.
  - `test/ui/component-tokens.test.ts`: `skeleton` in the fixed list `COMPONENTS` and among the components with six tokens. `test/ui/component-tokens-catalog.test.ts`: `skeleton` in the fixed list `COMPONENT_NAMES`.
  - `test/ui/owner-look-template.test.ts` (it stays in the template, so the colors of an app never make AC-13 or AC-14 red there), `test/ui/contrast.test.ts`, `test/ui/contrast-themes.test.ts`, `test/rails/design-skill.test.ts`, `test/rails/new-resource-list.test.ts`, `account-page.test.tsx` and `files-page.test.tsx` get new cases, no changed ones.
  - `test/ui/oklch-contrast.ts` (a helper of the contrast tests) refuses a color in a mix that it cannot read, where it took black.
  - `e2e/design-system-coverage.spec.ts`: only its time limit, which grows with the number of parts, because a slow runner went over the fixed 30 s; it waits for the content, so the delay is no problem.
- **Existing tests that must stay green unchanged:**
  - they wait for the word or the role: `src/core/web/ui/async-view.test.tsx`, `src/web/features/design-system/catalogue-states.test.tsx`, and every other `async-view*.test.tsx`;
  - "Loading…" of `PagedView`, which does not change: `paged-view.test.tsx`, `table-page.test.tsx`, `src/web/accounts-status-line.test.tsx`;
  - messages: `toast.test.tsx` and `toast-effect-timers.test.tsx` (gone at exactly 5000 ms, the maximum with one error and with three), `src/web/session-switch-messages.test.tsx`, `e2e/trial-screen.spec.ts` (place above the bottom bar), `e2e/kit-shell.spec.ts` and `e2e/offline-and-print.spec.ts` (class `z-toast`), and `e2e/owner-look-template.spec.ts`, which measures the border of a message in high contrast mode;
  - tabs-and-row-actions/AC-39 in `test/rails/design-skill.test.ts`: step 5 still ends with its four rules;
  - `e2e/fixtures/app-theme-baseline.json`: the message keeps its padding, border and shadow, so no entry changes. The browser tests ask for less motion by default (`playwright.config.ts`), so nothing slides in them.
- **Living specs, updated in this PR by the main session:** [app-thema](app-thema.md) (`toast` has six tokens, `skeleton` is a new group of four in the list of components), [design-skill](design-skill.md) (the text of step 5), [resource-generator](resource-generator.md) ("loading: the text from AsyncView"), [eigen-account](eigen-account.md) (loading of the page), [schillen](schillen.md) only if its text on the maximum proves untrue. No criterion of these becomes untrue.
- **Generator:** `scripts/kit/templates/page.tsx.tmpl`.
- **Catalogue:** a section `Skeleton` in "Notices and status" with the four shapes, and an example with a button for the list and one for the table that loads for two seconds and then shows the real one, as high as its skeleton; the seven new tokens in `src/web/features/design-system/component-tokens.ts`.
- **Starter:** `e2e/loading-and-messages-template.spec.ts` and its harness, if it gets one, go in the `exclude` of `e2e` in `.kit/starter.json`. Helpers in `e2e/support` get no value that an app may set.
- **Docs:** `docs/golden-path.md` (the paragraph on messages, and the step on lists), `docs/ui-data-display.md` (`skeleton` with a table), `docs/ui-kit-basics.md` (component tokens), `docs/ui-ux-patterns.md` (loading), `docs/design-system-catalogue.md`, and the design track: the choice on error messages with its exception, route ultra for piece 20, and at piece 13 that a table skeleton becomes cards together with the table.
- **Bundle:** the limit of the catalogue in `src/web/bundle-budget.ts` goes from 310 to 320 kB; the limits of the other screens stay. The approved version of this spec said that no limit would go up. In CI an app with one own screen came to 312 kB, so the owner decides on this with the PR.
- **API of the kit:** nothing is removed. Changelog fragment `docs/template-changelog.d/claude-loading-and-messages.md`, kind `changed`, with under "When updating":
  - every `AsyncView` shows gray lines after 300 ms; the word "Loading…" is there only for a screen reader. Give a list, table or card its own shape with `skeleton`;
  - an app test that waits for the visible word keeps working, but one that asks for it within 300 ms in a browser must wait;
  - messages slide and fade; a browser test that allows motion waits until a message is in place before it measures it;
  - an error message stays until it is closed, with one exception: a fourth error pushes out the oldest. A success no longer pushes out an error, so four messages can show;
  - after closing a message with the keyboard the focus goes back to where it was; after a click or a tap nothing changes;
  - the new tokens; look at the gray rows in your own colors, and set `--skeleton-color` when they are too faint.
- **Checks:** `check:catalog` (an example per shape), `check:budget` (a growing skill needs a `Factory-growth:` line in the PR), `ui:check`, `ratchet`, lint rail `classes-kit`. No migration, policy or permission check.

## Out of scope

- A button such as "Undo" in a message, and a duration that a screen or an app sets.
- Messages that make room for each other with a smooth movement, and swiping one away.
- Another behavior on touch, and a guard against a double click on the close button.
- A skeleton for a gallery, a form, tiles or the sessions table; skeletons for a refetch, a next page or a route that loads its code.

## Test plan

- The tester writes the new files before the build; the criteria name them. `pnpm ui:check` runs the browser tests.
- A slow answer is the real one, held in the browser with `page.route` and then let through; nothing is faked.
- AC-16, AC-18 and AC-40 to AC-42 set `currentTime` of the paused animations, or read in a loop of frames, instead of waiting for a moment. AC-17 records the visibility on every frame from the start of the page.
- AC-14 mixes the bar with the surface as the browser does with opacity: in sRGB, not in oklab.
- AC-28 to AC-32 use fake timers, which also drive the frames. AC-44 and AC-46 to AC-48 give the element a stand-in for `getAnimations`: jsdom has none.
- AC-2, AC-22, AC-24, AC-33, AC-45 and AC-55 can partly pass before the build: they hold what must not break.
- By hand, by the owner or the main session, reported in the PR: the catalogue (is the breathing calm, does a message in a stack leave well), Safari, Firefox and a real phone.
- **By hand, a screen reader** on the account list with a slow answer ("Loading…" once) and a fast one (nothing). Not done before the PR is ready: the PR says so at the top, and the owner does it before landing or lands without it knowingly. If it does not speak with the slow one, the fallback is a status that is always present and empty, outside the hidden wrapper, and gets its text when the delay ends. That needs a timer in script, and then `src/core/web/ui/async-view.test.tsx:41` and `src/web/features/design-system/catalogue-states.test.tsx:31`, which read the word directly after the first render, must wait for it: a change of existing tests, with this as the reason in the PR.

## Open questions

- **OV-1 ✅ decided** — By the owner (1 January 2027): when a fourth error comes while three are still open, the oldest one goes, so the messages never cover a whole phone. It is the one exception to "an error message stays until it is closed"; a success message never pushes an error away.
