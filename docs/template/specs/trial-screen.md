---
status: proposed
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

n/a — no database. The example data stands in the source; what a visitor does lives in the memory of the page and is gone after a reload (R-WEB-08).

## Routes and error codes

n/a — no API route, permission or error code. One screen route, `src/web/routes/_app/design-system_.example.tsx`, with `guard('design-system:read')`; a file of the kit, as the catalogue is.

## Integration

n/a — no external service.

## Copy the shape of

- `src/web/routes/_app/design-system.tsx` — a guarded kit route with `validateSearch`, in a chunk of its own
- `src/core/web/ui/nav-counter.tsx` — a number with a label for a screen reader
- `src/core/web/ui/list.tsx` — `surface`, title and description of a row
- `src/core/web/ui/button-recipe.ts` — hover, press, disabled and focus of something to press
- `test/ui/contrast-menu.test.ts` — contrast of a new pair in every theme

## Reuse and UX

### The task

Someone behind a bar puts an order on the name of a member, dozens of times an evening. The title is "Tonight".

1. Tap a product: it is counted, on the row itself ("2"), and a bar appears at the bottom of the window with "3 products, €6.80", "Clear" and "Choose member". Another tap adds one more. "One less" stands beside a row that is counted.
2. "Choose member" opens a dialog "Who is this for?" with one row per member.
3. A member closes the dialog, puts the order at the top of "Latest orders", lowers the stock, raises revenue and number of orders, empties the bar, and shows the message "Ordered for Lisa Bakker" with "Undo". The focus goes to the heading of "Latest orders".
4. "Undo" takes back exactly that order, also when a later one was placed. "Order again" and "Undo order" stand under "More options" of each order. "Order again" is unavailable, with the reason, when the stock does not allow it.

Order on the page: title; revenue, orders and almost empty side by side; products with the kinds above them; latest orders. On a phone the products come directly after the revenue, because they are the task. Clear asks nothing: nothing is lost that three taps do not bring back.

### Parts of the kit

- **`ActionRow`** (new): a row that is one button, with an optional `leading`, `title`, `description`, `trailing` and `count`. `count` shows as a pill and is part of the accessible name through `countLabel`. `disabled` dims by color, not by see-through, and the text stays readable. A second button never sits inside it: "One less" stands beside it. Nearest: `ListItem`, which is no button.
- **`Meter`** (new): a name, a value in words and a bar that shows its share of `max`, with `tone` `1` to `4` for the color of a kind or `primary`. The empty part is hatched. It uses `role="meter"` with `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-valuetext`; a value above `max` fills the bar and keeps its words; below 0 or not a number is a fault of the caller (`assert`). Nearest: `StatTile`, which shows no share.
- **`StatTile`** gets `look`: `plain` (default, unchanged) or `heavy`: the deep blue card with the large figure. At most one per screen, which `docs/ui-kit-basics.md` says.
- **`Avatar`** gets `icon` and `kind` (`1` to `4`): a round icon in the color of its kind, for things instead of persons. Without them nothing changes.
- **`useToast()`**: `success(message, { action: { label, run } })`. Such a message does not disappear by itself, runs the action once and closes. Without an action nothing changes.
- Reused as they are: `BulkActions` for the bar, `Dialog`, `Button` with `aria-pressed` for the kinds, `List`, `ListItem`, `DropdownMenu`, `PageTitle`, `Card`, `Section`.

### New values

In the semantic layer, light and dark, from the design of the owner: `--hero`, `--hero-foreground`, `--hero-glow`, `--hero-deep`; `--chart-1` to `--chart-4` with `--chart-foreground`, for icons and charts only; `--type-figure` with its leading. No existing value changes. No text stands on the glow of the heavy card. A color that misses its contrast gets slightly darker or lighter, and the PR names it.

### Different from the design

- "New order" on top is left out: tapping a product already starts one. "Update stock" and the bell are left out: they lead to nothing here.
- Again and undo stand in a menu instead of behind a swipe, which stays for later.
- The two bars side by side of tonight and yesterday are two `Meter`s, as the design has them on the phone.

## Acceptance criteria

- **trial-screen/AC-1** — Given the screen, when someone taps a product twice and another once, then both rows show their number and the bar says three products and the right total; "One less" takes one off, and "Clear" empties everything and hides the bar. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-2** — Given a product with one left, when it is counted once, then a further tap adds nothing and the row says that nothing is left; a product that is out says "Out" and cannot be chosen. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-3** — Given chosen products, when a member is chosen, then the order stands on top with its products and amount, stock, revenue and number of orders have changed, the bar is gone and a message names the member. Closing the dialog without a member keeps the choice. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-4** — Given two orders placed after each other, when the first is undone, from its message or its menu, then only that one goes and stock, revenue and number are as if it was never placed; undoing it a second time does nothing. Test: `src/web/features/design-system/trial-screen.test.tsx`
- **trial-screen/AC-5** — Given only a keyboard, then an order can be placed and undone, each stop has visible focus, and after a member is chosen the focus is on "Latest orders". Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-6** — Given a kind is chosen, then it stands in the address, only its products show, chosen products of another kind stay counted, and Back restores the earlier kind; an unknown kind shows all. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-7** — Given a phone of 375 by 812, then the first product is in the first view; with products chosen the bar stays in view at every width and covers no element with focus, at 200 % text too. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-8** — Given the heavy card at 320 and 1280 px and at 200 % text, light and dark, then every pixel behind its text gives that text a contrast of 4.5, large figures 3. Test: `e2e/trial-screen.spec.ts`
- **trial-screen/AC-9** — Given a `Meter`, then name, value, maximum and the words are in the accessibility tree, also at 0 and above the maximum. Test: `src/core/web/ui/meter.test.tsx`
- **trial-screen/AC-10** — Given a message with an action, then it stays until used or closed, two quick presses run the action once, and a message without one still disappears after its time. Test: `src/core/web/ui/toast-action.test.tsx`
- **trial-screen/AC-11** — Given every theme, light and dark, then each kind reaches 3 against the card and the empty part of a meter, and the icon on it 3. Test: `test/ui/contrast-kinds.test.ts`
- **trial-screen/AC-12** — Given the screen with an order in progress, then `checkScreen` finds nothing at its widths and in both themes. Test: `e2e/screens.spec.ts`

## Edge cases

- Long names wrap to a second line; the amount stays in its column, on one line.
- Quick double taps count twice, never beyond the stock.
- Less motion: no shrink on press. High contrast: the filled part of a meter and the edge of a row stay visible.
- A reload starts again with the example data; leaving the screen loses the order in progress, without a question.

## Also affects

`/design-system` (an example of each new part and option, and the link to the screen), `docs/ui-kit-basics.md`, the list of tokens, `.kit/starter.json`, `e2e/screens.ts`. An app that already has its own `e2e/screens.ts` adds the entry by hand; the changelog gives it.

## Out of scope

Real data, swiping, a stock screen, messages behind a bell, the bottom menu and tables as cards on the phone (piece 13), other themes (piece 14), paging.

## Test plan

Unit tests for the counting and the parts, a contrast test per theme, browser tests for keyboard, address, phone and heavy card. The browser tests against the real stack run in CI.

## Open questions

For the owner, with the PR: does every new app get this screen in its catalogue? Built as yes; the other way is one line in `.kit/starter.json`.
