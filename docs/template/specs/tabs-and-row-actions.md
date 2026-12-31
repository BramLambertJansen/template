---
status: approved # piece 19 of docs/plans/backlog/design-track.md
namespace: tabs-and-row-actions
---

# Tabs with a line, an accordion as one whole, and row actions

## Goal

Tabs look like tabs, an accordion looks like one whole, and the actions of a table row are an icon or stand behind three dots. Piece 19 of [the design track](../../plans/backlog/design-track.md), points 1, 6 and 12 of the owner.
Route: ultra (it changes a skill, and the account list). The owner lands it.

## Roles and who sees what

Everyone who sees tabs, an accordion or a table with row actions. No new role or permission: which actions a row offers stays as it is. A developer of an app changes the look with tokens in `src/web/styles/theme.css`.

## Data changes (with grants)

n/a — components, styles, texts and a skill; no data is stored. The actions behind the buttons do not change, nor what they log.

## Routes and error codes

n/a — no route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/web/ui/action-row.tsx` — a row that is one plain `<button>` with its own classes, for the heading of the accordion and for a tab.
- `src/core/web/ui/nav-item.tsx` and `src/core/web/ui/sidebar.tsx` — the tip of the collapsed side menu: hover, keyboard focus, Escape.
- `src/core/web/account/accounts/row-actions.tsx` — `keepMenuShut` and the busy menu button.
- `e2e/field-as-one-template.spec.ts` — a browser test that stays in the template.

## Reuse and UX

One new component, `RowActions`. `Tabs` and `Accordion` keep their props and their behavior; only their look changes.

### Tabs

- **Look.** A row of words on a line of 1px in `--border`. Under the chosen tab lies a thick line. No fill, border or pill, at rest or on hover. The chosen tab and a hovered one have the text color `--foreground`, the others `--muted-foreground`.
  Every tab has the same weight (medium), so no word moves when the choice changes; the design makes the chosen one bolder.
- **A plain `<button>`**, no `Button`: fill, press, padding, radius and the gray look of a disabled button would all have to be reset. It keeps `role`, ids, `aria-*`, `tabIndex`, `disabled` and handlers as they are. At least `--control-h` high (48px).
- **Width, one rule for few and many tabs.** The row is as wide as its words, and at least `min(100%, var(--tabs-row-width))`. Each tab gets an equal share and is never narrower than its words (`flex: 1 1 0` with `min-width: max-content`). So three short tabs are equal columns of 420px together,
  and eight tabs are each as wide as their words. A row that does not fit scrolls inside a wrapper around the tablist; the words never wrap. Both lines are inside the scrolling part.
- **The sliding line is CSS** (anchor positioning): the chosen tab has an `anchor-name`, the tablist has `anchor-scope`, and `::after` of the tablist takes its start and end from that anchor and has a transition on both. No measuring in script and no inline style.
- **Two speeds, as in the design:** the edge in the direction of travel takes `--motion-normal`, the other twice that, so the line stretches and then follows. CSS cannot know the direction, so the tablist gets `data-forward="true"` or `"false"` from the order of the old and the new tab.
  That is one small state in `Tabs`, set while rendering, as `ConfirmDialog` does with `wasOpen`.
- **Without anchor positioning** the chosen tab draws the same thick line itself, without sliding. That is the default; the sliding line stands inside `@supports (anchor-scope: --x)`, which also takes the plain one away.
- The thick line is drawn with a border, not a background: high contrast mode drops backgrounds. It is at least 3px there, as today.
- The focus ring lies inside the tab, because the scrolling row would cut it off outside. The thick line lies below the tab, so it does not cover the ring.

One utility `tabs-line` in `src/core/web/styles/index.css` holds the lines. It replaces `border-tabs-indicator`, which goes, also from `src/core/web/ui/cn.ts`.

| Token (`tabs`, 4 of at most 6) | Default | An app that had set it |
|---|---|---|
| `--tabs-indicator-width` | `3px` (was `0px`) | gets its own value as the thickness of the sliding line; with `0px` there is no line, except in high contrast mode |
| `--tabs-radius` | `calc(var(--radius) * 0.6)` (was a pill) | gets its own value, which now rounds only the focus ring |
| `--tabs-indicator-color` (new) | `var(--primary)` | n/a |
| `--tabs-row-width` (new) | `26.25rem` (420px) | n/a; `100%` spreads the tabs over the page, `0px` keeps each as wide as its words |

### Accordion

- One box, as now, without padding of its own. The headings and their contents lie in it from edge to edge, with a line of 1px between the items.
- **The heading** is a plain `<button>` over the full width inside its `h2`, `h3` or `h4`: at least 64px high, title at the start, semibold, wrapping. No fill, radius or press effect that shows; on hover the title is underlined.
- **The chevron** (`ChevronDown`, `aria-hidden`, muted) stands at the end and turns half a turn when the item is open. The plus and minus go. See OV-1.
- **One left line:** title and content have the same padding at the start and the end. Between an open heading and its content there is no line.
- **The focus ring** lies inside the heading and has the radius of the card, so it follows the round corners of the box.
- **Disabled:** `aria-disabled` as now, half visible, no gray fill.
- Opening stays immediate (`hidden`); only the chevron moves. No tokens of its own: it follows `--card-*`, `--border` and `--ring`.

### RowActions

New in `src/core/web/ui/row-actions.tsx` (new), exported through `src/web/ui/kit.ts`. The nearest component is `DropdownMenu`: it gives the menu, but no icon buttons beside it, no name or tip for its button, nothing that keeps it shut while busy, and it loses the focus after a dialog.

```ts
export interface RowAction {
  readonly label: string; // the accessible name and the tip
  readonly icon: LucideIcon;
  readonly onSelect: () => void;
  readonly busy?: boolean;
}
export interface RowActionsProps {
  readonly label: string; // the accessible name of the dots: starts with the core text `rowActions`, then the row
  readonly shown?: readonly RowAction[]; // as icons, the most used action first
  readonly menu?: readonly MenuItem[]; // behind the three dots
  readonly busy?: boolean; // the whole row
  readonly menuButtonRef?: Ref<HTMLButtonElement>;
}
```

- **Icons** are `Button variant="ghost" size="icon"`, muted, the dots (`Ellipsis`) too. The order is `shown`, then the dots. Each is at least 44 by 44 px.
- **The place of an action does not depend on how many there are.** One action in `menu` stays behind the dots. `shown` without `menu` gives no dots. Without any action nothing is rendered, as today in the own row of the account list.
- **Busy.** `busy` makes every button busy: `aria-disabled`, never `disabled`, so the focus stays. The dots then open by no click, Enter, Space or ArrowDown, and the items of an open menu are disabled. `keepMenuShut` moves here with its comment, out of the account list. `busy` on one action holds for that icon only.
- **Focus.** An item of the menu first puts the focus on the dots and then runs. A `Dialog` that the action opens therefore gives the focus back to the dots when it closes, without work in the screen. Measured with today's `DropdownMenu` and `ConfirmDialog`: without this step the focus lands on `body`, with it on the dots, by keyboard and by mouse.
  The hosts of the account list keep `focusAfterDialog`, which points to the same button through `menuButtonRef`.
- **The tip** shows on hover and on keyboard focus: at an icon its `label`, at the dots a short general text, the new core text `rowActions` ("Actions"). It is `aria-hidden`; the accessible name stays `label`. That of the dots must contain the general text ("Actions for …"), so that someone who says what they see reaches the button.
  - **One line, directly above the button, without a gap, 24px high** (`text-sm`, the smallest size of the kit, with 2px above and below; never wrapping). A row is 72px and a button 48px, so exactly 24px is free between the buttons of two rows: the tip fits there and covers no button of a neighboring row. It never lies over the button itself, and the pointer can go onto it.
  - **Hover** is handled on the wrapper that holds button and tip, so the tip stays while the pointer is on either. **Keyboard focus** (`:focus-visible`) is handled on the button. Both count for the same id, so when the pointer leaves, a tip of the focus stays.
  - It is gone while the menu is open. Escape hides it and leaves the focus.
  - It stands beside the button in the wrapper, not inside it: a button that shrinks on a press would move a fixed tip inside it.
  - **Shared with the collapsed side menu**, in `src/core/web/ui/tip.tsx` (new): the state (`useNavTip`: hover, focus, Escape, scrolling), the handlers, split in a hover part and a focus part, and the colors, corners and type of the bubble. It has three users: `nav-item.tsx`, the collapse button in `shell-menu.tsx`, and `RowActions`.
    The state then compares the id, no longer the element, because hover and focus come from two elements here. The side menu keeps its place, its padding and its behavior.
  - **Different here:** the place and the padding. One utility in `index.css` places it with anchor positioning (`position: fixed`, `position-area`, the ends in one line, fallbacks that turn it to below or to the other side), so the scrolling frame of a table does not cut it off. A browser without it shows the tip above the button inside that frame.
  - High contrast mode drops the fill, so the tip has a transparent outline, drawn inwards, that shows there and takes no room.

### The two lists

| List | As icon | Behind the dots | Name of the dots |
|---|---|---|---|
| Accounts (`AccountActions`) | none | the items of today, in the same order | `texts.accounts.rowActions(name)`: "Actions for {name}", as today |
| Files | "Download" (`Download`) | "Delete" | new text `files.rowActions(filename)` |

On the files page `RowActions` in the screen file becomes `FileActions`. A running download makes only its own icon busy, as today. The example table of the catalogue shows "View" as an icon (`Eye`) with the same name.

### Text

New in `src/web/copy`: `files.rowActions`: "Actions for {filename}" (en), "Acties voor {filename}" (nl). "Download" and "Delete" stay the texts of today.

New core text `rowActions`: "Actions" (en), "Acties" (nl), the tip of the dots in every table.

### The rules in the skill `design`

`.claude/skills/design/SKILL.md`, at the end of step 5, literally:

```text
- Tabs switch parts of one page, pills filter or choose, a button does something, a link goes somewhere.
- Actions in a table row (`RowActions`): an icon for a clear first one, the rest and delete behind three dots.
- What belongs to one field (clear, show, search) stands inside it, as an icon with a name.
- A choice from a list is a `Select` or `Combobox`. A button at work shows it is busy.
```

These are the five rules of the design track, the second in the words of the owner's later answer. The skill goes to every app as it is (`trees` in `.kit/starter.json`), so there is no second copy. Its size limit goes up with it: see OV-2. The rule on skeletons: see OV-3.

### States

| State | Behaviour |
|---|---|
| Nothing chosen in `Tabs` | no thick line; when a tab is then chosen, the line is there at once, without sliding |
| Disabled tab | half visible, as today not reachable; the line never lies under it |
| Hover, focus, busy | as above per part |
| Disabled heading of an accordion, disabled item of a menu | half visible, does nothing; an icon of a row has no disabled state |
| Dark, app theme, `ThemeScope` | through the tokens, also in a nested part of the page |
| High contrast | both lines of the tabs, the lines of the accordion, the icons and the edge of the tip show (the card draws its own border there, as today) |
| Reduced motion | the line and the chevron stand in their new place at once |
| Right-to-left | logical sides everywhere; the line slides the right way. The arrow keys stay as they are |
| Text at 200 % | tabs scroll, titles wrap, icons keep their size |
| Touch | a tap does the action; the tip shows at most while the finger is down |
| Print | as today |
| Loading, empty, error, success, stale | n/a — the screen around it shows them |

### Parts

| Part | Origin |
|---|---|
| `Tabs`, `Accordion` | adjusted |
| `RowActions` | new; nearest `DropdownMenu`, its lack stands above |
| `Button`, `DropdownMenu`, `ConfirmDialog`, `DataTable`, the tip of the side menu | reused |

## Acceptance criteria

Browser criteria run on `/design-system`, unless the criterion says otherwise. The test may add tabs, attributes or a style to an example in the page.

**Tabs**

- **tabs-and-row-actions/AC-1** — Given the tabs of the catalogue, then no tab, chosen, not chosen or hovered, has a background, border or shadow; the row has a line of 1px over its full width; and the thick line is 3px high and starts and ends where the chosen tab does. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-2** — Given that motion is allowed, when a tab further on is chosen, then the line is seen between the old and the new place, its end arrives before its start, and it ends under the new tab; when a tab further back is chosen, its start arrives before its end. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-3** — Given reduced motion, when a tab is chosen, then the line is under it in the next frame. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-4** — Given three tabs with short words, then they are equally wide, together 420px at 1280 px and the full width of their container at 375 px. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-5** — Given eight tabs at 375 px, with text at 100 % and at 200 %, then no word wraps or is cut off inside its tab, the row scrolls inside itself and the page does not scroll sideways; when End and Enter are pressed, the last tab and the line under it are in view. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-6** — Given high contrast mode and `--tabs-indicator-width: 0px`, then the line under the chosen tab is 3px and its color differs from the background. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-7** — Given `dir="rtl"`, when another tab is chosen, then the line ends exactly under it. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-8** — Given several `Tabs` on the page and one inside a panel of another, then each row has one line, under its own chosen tab. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-9** — Given `Tabs` with a value that no tab has, then there is no thick line. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-46** — Given `Tabs` with a value that no tab has, when a tab is chosen, then the line is under it at once, without sliding, also when motion is allowed. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-54** — Given that the chosen tab disappears, then the line is under the tab that takes over. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-47** — Given that the chosen tab becomes disabled, then the line is under the tab that takes over. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-48** — Given the default look, then every tab is at least 48px high and has at least 12px of room on both sides of its words. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-53** — Given a disabled tab, then it is half visible and has no fill or line of its own. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-10** — Given a nested `[data-app-theme]` that sets the four tokens, then the tabs inside it have that thickness, color, radius of the ring and width, and tabs outside it do not. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-11** — Given keyboard focus on the first, the last and the chosen tab, then the ring lies wholly inside the tab and the thick line does not cover it. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-12** — Given a choice further on, then the tablist has `data-forward="true"`; given one further back, `"false"`; also when the parent changes the value. Test: `src/core/web/ui/tabs-line.test.tsx`
- **tabs-and-row-actions/AC-13** — Given the production build, then its CSS holds the sliding line only inside `@supports (anchor-scope: …)`, and the plain line of the chosen tab outside it. Test: `test/ui/bundle.test.ts`
- **tabs-and-row-actions/AC-14** — Given every theme of the app, light and dark, then `--tabs-indicator-color` has a contrast of at least 3:1 with `--background` and with `--card`. Test: `test/ui/contrast-themes.test.ts`
- **tabs-and-row-actions/AC-52** — Given the default look, light and dark, then `--tabs-indicator-color` has a contrast of at least 3:1 with `--background` and with `--card`. Test: `test/ui/contrast.test.ts`

**Accordion**

- **tabs-and-row-actions/AC-15** — Given the accordion of the catalogue, then each heading is as wide as the box inside its border, has no background, also on hover, and the text of a title starts on the same line as the content below it. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-16** — Given an item, when it opens, then its chevron has turned half a turn, and back when it closes; with reduced motion at once. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-17** — Given an item, then its button has the title as its whole name and text, without a plus or minus, and one icon that is `aria-hidden`. Test: `src/core/web/ui/accordion-look.test.tsx`
- **tabs-and-row-actions/AC-18** — Given keyboard focus on the first and the last heading, then the ring lies inside the round box. Test: `e2e/owner-look-template.spec.ts`
- **tabs-and-row-actions/AC-19** — Given a long title at 320 px with text at 200 %, then it wraps, the chevron keeps its size, and neither the box nor a page with only the Accordion scrolls sideways. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-20** — Given a disabled item, then its heading has no fill and no line of its own, is half visible and can have the focus. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-49** — Given the default look, then every heading is at least 64px high. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-50** — Given three items of which the first is open, then a line of 1px runs over the full width between the items, and there is none below the last one or between the open heading and its content. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-51** — Given high contrast mode, then the lines between the items show, in a color that differs from the background. Test: `e2e/tabs-and-row-actions-template.spec.ts`

**Row actions**

- **tabs-and-row-actions/AC-21** — Given `shown` and `menu`, then each action of `shown` is a button with its `label` as name and no visible text, and after them comes one button with the name `label` and `aria-haspopup="menu"` that opens exactly `menu`, in that order. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-22** — Given only `shown`, then there are no dots. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-23** — Given one action, in `menu`, then there are only the dots, and the action is in their menu. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-24** — Given neither, or two empty lists, then nothing is rendered. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-25** — Given `busy`, then every button has `aria-disabled` and not `disabled`; a click, Enter and Space on an icon do nothing; and a pointer press, Enter, Space and ArrowDown on the dots open nothing. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-26** — Given an open menu, when `busy` comes, then a click on an item does nothing. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-27** — Given `busy` on one action of `shown`, then only that button is busy, and the dots open. Test: `src/core/web/ui/row-actions.test.tsx`
- **tabs-and-row-actions/AC-28** — Given the pointer on a button, or keyboard focus on it, then its tip shows: the `label` of an icon, and the core text `rowActions` at the dots; without both it does not, also not after a click of the mouse when the pointer has left. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-29** — Given a tip, by hover and by keyboard focus, when Escape is pressed, then it is gone and the focus stays. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-40** — Given the tip of the dots, when the menu opens, then the tip is gone while it is open. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-42** — Given a tip by hover, when the pointer goes from the button onto the tip, then the tip stays, also a second later; when it leaves both, the tip is gone. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-43** — Given two rows below each other in the default look, when the pointer goes from the dots of the lower row straight up to the dots of the upper one and clicks, then the menu of the upper row opens. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-44** — Given the default look, with text at 100 % and at 200 %, then a tip overlaps no button of a neighboring row, and there is no gap between the tip and its button. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-45** — Given a tip, then its text stands on one line, and at the dots the accessible name of the button contains it, for the names of the kit in every language set. Test: `e2e/tabs-and-row-actions-template.spec.ts`, `src/web/copy/row-actions-names.test.ts`
- **tabs-and-row-actions/AC-30** — Given a button at the top, at the start and at the end of the window, at 320 and 1280 px, and in a table that scrolls sideways, then its tip lies wholly inside the window, does not cover the button and is not cut off. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-31** — Given a menu item that opens a `ConfirmDialog`, when the dialog is cancelled, then the focus is on the dots, both when it was opened with the keyboard and with the mouse. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-32** — Given `RowActions` at 320 px, then each button is at least 44 by 44 px. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-41** — Given high contrast mode, then the tip has a visible edge. Test: `e2e/tabs-and-row-actions-template.spec.ts`
- **tabs-and-row-actions/AC-33** — Given the examples of `Tabs`, `Accordion` and `RowActions`, the last with its tip and then its menu open, in light and in dark, then `scanAxe` finds nothing and no CSP violation is reported. Test: `e2e/tabs-and-row-actions-template.spec.ts`

**The two lists**

- **tabs-and-row-actions/AC-34** — Given the account list, then a row has one button, with an icon, the name "Actions for {name}" and no visible text, and the own row has none. Test: `src/core/web/account/accounts/account-row-actions.test.tsx`
- **tabs-and-row-actions/AC-35** — Given an admin who uses only the keyboard, when they open the menu of a row, choose "Delete" and cancel, then the focus is on the menu button of that row. Test: `e2e/account-delete.spec.ts`
- **tabs-and-row-actions/AC-36** — Given the file list, then a row has the icon button "Download" and the button "Actions for {filename}" with only "Delete" in its menu. Test: `src/web/features/files/files-page.test.tsx`
- **tabs-and-row-actions/AC-37** — Given a file and only the keyboard, when the user presses Enter on "Download", then the file is downloaded; when they then open the menu, choose "Delete" and press Escape in the dialog, the file is still there and the focus is on the menu button. Test: `e2e/files.spec.ts`
- **tabs-and-row-actions/AC-38** — Given a download that is running, then only its icon is busy and "Delete" can still be chosen. Test: `src/web/features/files/files-page.test.tsx`

**The skill**

- **tabs-and-row-actions/AC-39** — Given the skill `design`, then step 5 holds the four lines above, literally. Test: `test/rails/design-skill.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A browser without anchor positioning | a plain line under the chosen tab (AC-13); the tip above the button, and the frame of a table can cut it off at the side | n/a |
| The chosen tab is out of view on a phone when the screen opens | as today: the row does not scroll by itself | n/a |
| Text size or window changes | the line follows its tab; it may slide there | n/a |
| The active tab disappears or becomes disabled | the recovery of today; the line goes to the tab that takes over | n/a |
| Two actions of one row with the same `label` | not supported, as in `DropdownMenu`: the label is the key | n/a |
| A very long file name or name of a person | the whole name in the accessible name; the tip of the dots stays short | n/a |
| An app makes its table rows lower (`--table-row-height`) or its buttons higher | the tip can lie over the edge of a button in the next row (3px at the lowest row that fits); it goes when the pointer leaves or on Escape | n/a |
| The first row of a table | the tip lies over the lower edge of the heading row | n/a |
| Keyboard focus with the tip above it | the tip covers the upper 4px of the ring, which lies outside the button; the rest of the ring shows | n/a |
| The row disappears while its dialog is open | as today: the page puts the focus on the table, the empty state or the status line | n/a |

## Also affects

- **Screens:** the catalogue (tabs, component index, look adjuster), the account list and the file list. Every table, `Tabs` and `Accordion` of an app follows by itself; row buttons that an app wrote out keep working.
- **Existing tests that change, because the behavior changes:**
  - `e2e/files.spec.ts`: files/AC-17 (twice) and page-buttons/AC-37 press "Delete" in the row; now they open the menu first. "Download" is still found by its name.
  - `src/web/features/files/files-page.test.tsx`: the same for web-kit-correctheid/AC-7 and page-buttons/AC-39 and AC-50; in AC-50 the busy buttons are "Download" and the dots.
  - `e2e/owner-look-template.spec.ts`: "in high contrast mode … the selected tab is recognisable" reads a border of the tab, now it reads the line; "the focus ring of the first and last trigger of an accordion …" demands 4px between button and box, now the ring lies inside (AC-18).
  - `test/ui/component-tokens.test.ts`: the row for `tabs.tsx` asks for `border-tabs-indicator`, now `tabs-line`.
  - `e2e/fixtures/app-theme-baseline.json`: `tabs-selected` and `tabs-unselected` measured anew, no other entry. `test/ui/fixtures/default-look.txt`: recorded anew with the command in `test/ui/default-look.ts`; the reviewer reads both diffs.
  - `e2e/support/app-theme-adjust.ts`: its part "tab" compares the chosen tab of the preview and the pasted theme; the tab itself no longer has the main color, so it measures the line (`::after` of the tablist). Used by `e2e/app-theme.spec.ts` and `e2e/app-theme-template.spec.ts`.
  - `test/ui/contrast.test.ts` reads no component tokens yet; for AC-52 it also reads `components.css`.
  - `test/ui/bundle.test.ts`: `cssRules` knows only the `@supports` block of the select; the tester extends it for AC-13. The test of field-as-one/AC-16 stays as it is.
  - `test/rails/design-skill.test.ts`: the size limit, by the answer to OV-2.
- **Existing tests that must stay green unchanged:** `tabs*.test.tsx`, `accordion.test.tsx`, `dropdown-menu-busy.test.tsx`, every test in `src/core/web/account/accounts/` and every `e2e/account-*.spec.ts` (they find the menu button by its name), `e2e/mail-outbox.spec.ts`, `e2e/rate-limit.spec.ts`,
  `src/web/session-switch-messages.test.tsx`, `sidebar-shell.test.tsx`, `e2e/shells.spec.ts` (the tip of the side menu), `e2e/ui-data-display.spec.ts` ("View" is still a name), `e2e/ui-collections.spec.ts`.
  `test/scripts/component-search-repo.test.ts` too: its question on actions behind a button on a row must still find `DropdownMenu`, so choose the words of `@purpose` of `RowActions` with that in mind.
- **`scripts/kit/catalog-source.ts`:** the variants of a component come in the order of its source. They came in the order in which the type checker read the files, so without the import of `Button` in the accordion that of `Button` changed.
- **Living specs, updated in this PR by the main session:**
  - [bestandsopslag](bestandsopslag.md): the row "Row buttons" (icon "Download"; menu "Actions for {filename}" with "Delete"), the focus order (per row download, menu), and the components.
  - [page-buttons](page-buttons.md) AC-50: "Download" and the menu button of the old rows are busy.
  - [ui-collections](ui-collections.md), "Accordion": every trigger is a plain button over the full width, no longer a `Button`.
  - [design-skill](design-skill.md): the text of step 5, and the size in AC-1 by OV-2.
  - [app-thema](app-thema.md): the `tabs` group has four tokens, and in "Piece 7 changes the recipe" the words "selected tab as a filled pill" become "selected tab as a filled pill (since spec tabs-and-row-actions a sliding line)".
  - No criterion of [ui-data-display](ui-data-display.md), [accountbeheer](accountbeheer.md), [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) or [account-module](account-module.md) becomes untrue.
- **Starter:** `e2e/tabs-and-row-actions-template.spec.ts` goes in the `exclude` of `e2e` in `.kit/starter.json`.
- **Docs:** `docs/ui-data-display.md` (tabs, `rowActions`, a part on `RowActions` with the rule on `label`, and its line numbers in `tabs.tsx`), `docs/ui-collections.md` (accordion), `docs/ui-kit-basics.md` (component tokens), `docs/design-system-catalogue.md`, and in the design track the rule on row actions, piece 19, and piece 20, which then names that the rule on skeletons goes into the skill `design` with it (OV-3).
- **Catalogue:** an example of `RowActions` in "Data display" with an icon and dots, only dots, and a busy switch; the two new tokens in `src/web/features/design-system/component-tokens.ts`.
- **Bundle:** the budget in `src/web/bundle-budget.ts` is not raised; its test is green today. The entry gains almost nothing: the tip is already in it.
- **API of the kit:** nothing is removed. Changelog fragment `docs/template-changelog.d/claude-tabs-and-row-actions.md` (new), kind `changed`, with under "When updating":
  - tabs have a sliding line instead of a filled pill, also where an earlier line of the same release says pill;
  - an app that set `--tabs-indicator-width` gets that as the thickness of the line: remove `0px`; `--tabs-radius` rounds only the focus ring; new are `--tabs-indicator-color` and `--tabs-row-width`;
  - no token brings the pills back: an app that wants them makes its own component in `src/web/ui`;
  - the class `border-tabs-indicator` is gone;
  - a full language set of the app needs the core text `rowActions`;
  - an app test that looks for the visible text of a menu button in the account list looks for its name;
  - for the row buttons of its own tables an app can use `RowActions`.
- **Checks:** `check:catalog`, `check:budget` (a growing skill needs a `Factory-growth:` line in the PR), `ui:check`, `ratchet`, lint rail `classes-kit`. No migration, policy or permission check.

## Out of scope

- Skeletons and messages with a timer (piece 20), the menu of the shells, new themes, and tabs that go to another address.
- An animation of the content of an accordion, icons or a red color in the menu, and a general tip component for other buttons.
- Row buttons in a `List`, a card or the trial screen, and arrow keys that turn around in right-to-left.

## Test plan

- The tester writes the new files and the changed tests before the build; the criteria name them. `pnpm ui:check` runs the browser tests.
- The place of the line is read from the box of the tablist and `getComputedStyle(tablist, '::after')`; `inset-inline-start` and `inset-inline-end` give pixels, also halfway. AC-2 reads both in a loop of frames right after the click.
- Measured beforehand in the installed Chromium (159) on small pages: the line follows its tab in rows of three and eight, in right-to-left, in a scrolled row and with several rows on one page; it does not run when the page opens, when a hidden row shows, or from "nothing chosen"; the back direction stretches too.
  The tip stands outside a scrolling frame of 300px and turns to below at the top and to the other side at the start of the window.
- Measured with the real `Table`, `Button`, `DropdownMenu` and styles, and a trial version of `RowActions`: row 72px, button 48px, tip 24px, no gap and no overlap, at 320, 375 and 1280 px, in right-to-left and in high contrast mode; at 200 % all three double. The pointer goes from button to tip without losing it, and from the lower dots
  straight up a click opens the upper menu. With the row height set to 3rem the rows are 69px and the overlap is 3px.
- AC-8, AC-9, AC-22 to AC-24, AC-35 and AC-48 can partly pass before the build: they hold what must not break.
- By hand, by the owner, reported in the PR: the catalogue, where tabs, pills and buttons must be told apart at a glance; Safari and Firefox (the line, the tip); a real phone; the keyboard and a screen reader on one row of the file list.

## Open questions

- **OV-1** — The chevron of the accordion. A: a plain arrow at the end of the row. B: the small filled disc of the design. Recommendation: A, taken in the build; a disc looks like a button of its own again, which was the complaint.
- **OV-2 ✅ decided** — By the owner: the limit of the skill `design` goes from 6144 to 6656 bytes (design-skill/AC-1). It had 2 bytes left and the rules need about 400.
- **OV-3** — The agreed rule that a list, table or card that loads shows its own shape as a skeleton. A: into the skill with piece 20, which brings the component. B: now. Recommendation: A, taken in the build; now it would make every agent build a skeleton of its own.
- **OV-4 ✅ decided** — By the owner: the most used action of a row is an icon, the rest stands behind three dots, and delete stands behind the dots. Our reading, told to the owner: in the account list no action clearly leads, so it shows only the dots.
