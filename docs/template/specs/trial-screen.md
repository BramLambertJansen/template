---
status: approved
namespace: trial-screen
---

# The trial screen and the parts it needs

## Goal

One complete work screen with example data in the look of the framework, so that the owner sees what a finished screen looks like and an agent that builds the next one has a good one to copy. Pieces 5 and 11 of [the design track](../../plans/backlog/design-track.md) in one: the look of piece 7 and the menus of piece 8 are there, so building it once in the old look adds nothing. Route: full. The owner merges and approves the screen.

## Roles and who sees what

| Who | What |
|---|---|
| Admin, in the template and in every app | the screen at `/design-system/example`, from a link in the catalogue; behind the guard of the catalogue, `design-system:read` |
| Everyone else | nothing: the guard refuses, as for `/design-system` |
| Agent in an app | the source of a screen that uses the parts as intended |

## Data changes (with grants)

n/a — no database. The example data stands in the source; what a visitor does lives in the memory of the page and is gone after a reload (R-WEB-08). One exception: the theme chosen at the end of the screen stays in this browser (spec [app-thema](app-thema.md), part C).

## Routes and error codes

n/a — no API route, permission or error code. One screen route, `src/web/routes/_app/design-system_.example.tsx`, with `guard('design-system:read')`; a file of the kit, as the catalogue is.

## Integration

n/a — no external service.

## Copy the shape of

- `src/web/routes/_app/design-system.tsx` — a guarded kit route with `validateSearch`, in a chunk of its own
- `src/core/web/ui/topbar-shell.tsx` — `useScrollRoomForBar()`: the real height of a bar as scroll padding
- `src/core/web/ui/list.tsx` — `surface`, title and description of a row
- `src/core/web/ui/button-recipe.ts` — hover, press, disabled and focus of something to press
- `test/ui/contrast-menu.test.ts` — contrast of a new pair in every theme
- `e2e/screen-check.spec.ts` — reading the pixels of a screenshot through a canvas

## Reuse and UX

Built from the parts of the kit; two are new and three get an option ("Parts of the kit"). The example data stands in the source, so the screen has no loading, busy, error or stale state; it has an empty one (no order left) and tells of success in a message.

### The task

Someone behind a bar puts an order on the name of a member, dozens of times an evening. The title is "Tonight".

1. Tap a product: it is counted, on the row itself ("2"), and a bar appears at the bottom of the window with the number of products and the total, "Clear" and "Choose member". Another tap adds one more. "One less" stands beside a row that is counted.
2. "Choose member" opens a dialog "Who is this for?" with one row per member.
3. A member closes the dialog, puts the order at the top of "Latest orders", lowers the stock, raises revenue and number of orders, empties the bar, and shows the message "Ordered for Lisa Bakker", which disappears by itself as every message does.
4. "Undo" stands on each order in "Latest orders", for as long as it is there, and takes back exactly that order, with the message "Order of Lisa Bakker undone". It asks nothing first, because the same order is back in a few taps; in an app where taking back costs more, a `ConfirmDialog` belongs here. Without any order left the list says so.

"Undo" and "One less" stand there more than once, so their accessible name goes on with the order or the product.

Clear asks nothing: nothing is lost that three taps do not bring back.

**Where the focus goes.** After "Choose member" and a member, and after "Clear": the region "Products", where the next order starts. After "One less" down to zero: the row of that product. After "Undo": the region "Latest orders". A row that has reached its stock, or is out, stays reachable (`aria-disabled`) and says why, so a tap that uses up the stock moves no focus. The dialog without a member gives the focus back to its button.

### Layout

One order in the source for every width, two columns from `lg`: on the left revenue and products (with the kinds above them), on the right orders, almost empty and latest orders. On a phone that reads as revenue, products, orders, almost empty, latest orders, so the task comes directly after the one large figure. Last, across the full width and before the bar, stands the choice of a theme; it belongs to the trial, not to the work screen, so an agent that copies this screen leaves it out. Only layout classes that `features/` allows.

### Parts of the kit

- **`ActionRow`** (new): a row that is one button, with an optional `leading`, `title`, `description`, `trailing` and `count`. `count` shows as a pill and is part of the accessible name through `countLabel`. `unavailable` dims by color, not by see-through, keeps the row reachable and does nothing on a press. A second button never sits inside it: "One less" stands beside it. Nearest: `ListItem`, which is no button.
- **`Meter`** (new): a name, a value in words and a bar that shows its share of `max`, with `tone` `1` to `4` for the color of a kind or `primary`. The empty part is hatched; the lines are decoration, because the words carry the value. `role="meter"` with `aria-valuemin` 0, `aria-valuemax`, `aria-valuenow` (never above the maximum) and `aria-valuetext` (the real words). A `max` of 0 or less, a value below 0 or not a number is a fault of the caller (`assert`). Nearest: `StatTile`, which shows no share.
- **`BulkActions`** gets `placement`: `inline` (default, unchanged) or `bottom`: it stays in view at the bottom of the window, gives the page scroll padding of its real height, and the messages of `ToastProvider` stand above it. On a phone it stands above the bottom menu (spec [schillen](schillen.md), part D). Without anything selected the box is gone while its status line stays for a screen reader, so the first product is announced.
- **`StatTile`** gets `look`: `plain` (default, unchanged) or `heavy`: the deep blue card with the large figure. At most one per screen, which `docs/ui-kit-basics.md` says.
- **`Avatar`** gets `icon` and `kind` (`1` to `4`): an icon on a round in the color of its kind, for things instead of persons; a theme that sets `--avatar-icon-look: plain` draws the icon itself in that color, without the round (spec [app-thema](app-thema.md), part F). Without them nothing changes.
- Reused as they are: `Dialog`, `Button` (with `aria-pressed` for the kinds), `List`, `ListItem` (the amount is its `trailing`, at the end of the line of the title), `PageTitle`, `Card`, `Section`, `Stack`, `Inline`, `useToast`.

### New values

In the semantic layer. From the design of the owner: `--hero`, `--hero-foreground`, `--hero-glow`, `--hero-deep` in light and dark; `--chart-1` to `--chart-4` in light, for icons and charts only; `--type-figure` with its leading. Chosen here, because the design has none: `--chart-foreground` and the dark values of the kinds. No existing value changes. No text stands on the glow of the heavy card. A color that misses its contrast gets slightly darker or lighter, and the PR names it.

### Different from the design

- "New order" on top is left out: tapping a product already starts one. "Update stock" and the bell are left out: they lead to nothing here.
- "Undo" stands on the order itself, not in the message and not behind a swipe; "Order again" is left out. A message with a button, and swiping, are pieces of their own.
- Revenue, orders and almost empty stand in two columns instead of three boxes side by side, so that one order serves phone and computer.
- The two bars of tonight and yesterday are two `Meter`s, as the design has them on the phone.

## Acceptance criteria

- **trial-screen/AC-1** — Given the screen, when someone taps a product twice and another once, then both rows show their number and the bar says three products and the right total; "One less" takes one off, "Clear" empties everything and the bar goes away. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-2** — Given a product with one left, when it is tapped twice quickly, then it is counted once, the row says that nothing is left and keeps the focus; a product that is out says "Out" and a tap counts nothing. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-3** — Given chosen products, when a member is chosen, then the order stands on top with its products and amount, stock, revenue and number of orders have changed, the bar is gone and a message names the member. Closing the dialog without a member keeps the choice. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-4** — Given two orders placed after each other, when the first is undone, then only that one goes, and stock, revenue and number are as if it was never placed; products already chosen for a next order stay chosen, a message names the member, and with every order undone the list says it is empty; each "Undo" has a name of its own. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-5** — Given only a keyboard, then an order can be placed and undone, each stop has visible focus, and after each action the focus is where "Where the focus goes" says. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-6** — Given a kind is chosen, then it stands in the address, only its products show, chosen products of another kind stay counted, and Back restores the earlier kind; an unknown kind shows all. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-7** — Given a phone of 375 by 812, then the first product is in the first view; with products chosen the bar stays in view, also at 1280 px and at 200 % text, covers no element with focus, "Undo" on the last order and the choice of a theme included, and a message covers neither the bar nor its buttons; a long name wraps while its amount stays on one line. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-8** — Given the heavy card at 320 and 1280 px and at 200 % text, light and dark, when its text is hidden and the pixels inside the boxes of the text are read, then each gives that text a contrast of 4.5, the large figure 3; the same reading finds a fault when the text is put on the glow. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-9** — Given a `Meter`, then name, value, maximum and the words are in the accessibility tree, at 0 and above the maximum too, where the value is the maximum and the words stay real; a maximum of 0, a value below 0 and one that is no number throw. Test: `src/core/web/ui/meter.test.tsx`
- **trial-screen/AC-10** — Given `BulkActions` without `placement`, then its elements and classes are as before; given `bottom`, then without a selection only the status line is there, the same element that announces the first selection. Test: `src/core/web/ui/bulk-actions-bottom.test.tsx`
- **trial-screen/AC-11** — Given every theme, light and dark, then each kind and `primary` reach 3 against the card and the surface of the empty part of a meter, the icon reaches 3 on its kind, and the text of an unavailable `ActionRow` reaches 4.5. Test: `test/ui/contrast-kinds.test.ts`
- **trial-screen/AC-12** — Given an order in progress, then `checkScreen` finds nothing at its widths and in both themes, and in high contrast mode the filled part of a meter and the edge of a row are visible. Test: `e2e/trial-screen.spec.ts`

## Edge cases

- Less motion: no shrink on press.
- A reload starts again with the example data; leaving the screen loses the order in progress, without a question.
- Amounts follow the language of the app: tests build them with the formatter of the kit.

## Also affects

`/design-system` (an example of each new part and option, the link to the screen, one swatch per new color), `docs/ui-kit-basics.md`, the list of tokens, `.kit/starter.json` (the route as kit and in `except` of the seed pattern for routes; the browser test as kit), `e2e/screens.ts`, `test/ui/bundle-budget.test.ts` (it finds the catalogue by the start of its name, which the new route shares), the class of the figure in `cn.ts`. An app that already has its own `e2e/screens.ts` has a red `check:catalog` after the update until it adds the entry, which the changelog gives in full.

## Out of scope

Real data, a message with a button, ordering again, swiping, a stock screen, messages behind a bell, the bottom menu and tables as cards on the phone (piece 13), paging.

## Test plan

Unit tests for the counting and the parts, a contrast test per theme, browser tests for keyboard, address, phone and heavy card. The browser tests against the real stack run in CI.

## Open questions

For the owner, with the PR: does every new app get this screen in its catalogue? Built as yes; the other way is one line in `.kit/starter.json`.
