# Design track: the new look of the template

Agreed with the owner on 30 December 2026: fifteen pieces, this order; pieces 16 to 20 came on 31 December and go before 12. Each piece starts with its own plan card. How a piece is built is decided in its brief or spec. The spec
[style-book](../../template/specs/style-book.md) replaces the style ladder (issue #1880): its part on own components and style is piece 2, the rest lapsed.

```text
Goal: every new app starts with the owner's design, can give it a face of its own, and stays one consistent whole however many screens agents build.
Open decisions: none
Not known yet: whether it stays tidy over many screens (piece 15 shows it); how it works in Safari and on a real phone (the owner looks after pieces 11 and 14)
Left out: a theme picker for users, swipe actions, large motion, landing pages, a second default look, code generated from a design tool
Assumptions: no app has to keep today's look, because there is no real app yet (pieces 7 to 11); a table counts to at most 10,000 rows (piece 9)
```

## What holds for every piece

- **Consistency, reuse and usability come first.** Something bold is chosen at the start of an app, or when the owner asks for it.
- **Three layers, all in place today.** BaseUI (`src/core/web`) is the owner's design and is replaced by an update. AppUI (`src/web/ui`, `src/web/styles`) belongs to the app: values, themes, own
  components. Screens (`src/web/features`) hold layout and content, never loose style. A theme only fills in other values; it never changes a screen or a component.
- **An own version of a component** gets its own name, is derived from the component of the framework and not forked (R-UI-02), and works in the screens of the
  app. Login and account management keep the version of the framework, in the colors of the app.
- **Accessible and responsive by default** (R-UI-06): WCAG 2.2 AA, 320, 375, 768 and 1280 wide, text at 200 %, targets of 44 pixels, light and dark. Where a design conflicts with it, accessibility
  wins and the difference is reported. The main task of a screen works with the keyboard alone and visible focus, with a test per main task. Nothing depends only on color, dragging or motion:
  designer and reviewer judge that. A green automatic check means "no faults found", not "proven accessible".
- **Options of components are added, never removed.** From the first real app on, an update does not change the default look, except to repair a fault.
- **The trial code of the preparation does not go in.** Each piece is built anew, with tests.
- **Other components of the design** (tooltip, choice cards, list and block switch, loading rows, bottom sheet) are built when a screen needs them, not in advance.
- **Stop and ask the owner** when a change that should be invisible shows, when a rule stands in the way, or when a piece fails twice.
- **Small motion is part of it** (color on hover, a slight shrink on press), and stops when the user asks for less motion.
- **The reviewer compares a new component** with its nearest neighbor: could that one have done it?
- **A piece that proves too large is split again.** The work can stop after piece 2, 5, 11, 12, 14 or 15, and what is there is useful on its own.
- **Where the design is.** Not in this public repo. The folder `frontend-vernieuwing/` in the files of the owner's Claude project holds the saved version (`ontwerp/2026-12-30_1798620359-8bfd/`, with
  `SHA256SUMS`), the full plan in Dutch (`PLAN.md`) and the concept for the skill of piece 4 (`concept-skill-design.md`). The live design is read through its link
  ([read-design-link](../../template/specs/read-design-link.md)), which the owner gives. Not reachable: ask the owner, never build from memory.
- **The design can change.** At the start of each piece the main session compares the live design with the last saved version, reports the difference per screen, and saves the new version beside
  the old one. A change for a finished piece becomes a small PR of its own. After piece 11 the code is the source.

## Pieces

```text
1. Find the component that already exists
Gives: an agent in an app searches components by what they do, its own first, then those of the framework, and sees by name what still lives inside one
screen; the screen rules come along.
Blocked by: the closing security scan of the framework refactor
Done when:
- in an assembled starter a search on purpose finds own and framework components, own first
- each hit says what it is for and where it is used; a component used nowhere is reported, not refused
- the starter holds the screen rules
Route: ultra: the screen rules in the starter are agent instructions
Lands: the owner

2. Keep the style of an app in one document
Gives: a style book per app with character, own idea, do and don't, good examples, and why each own component exists.
Blocked by: piece 1
Done when:
- an own component without a line in the style book is refused
- short recipes per task: other mood, extra theme, adjust, own component, merge doubles, take in an update
- what is left of the spec stijlladder is gone, and issue #1880 is closed
Route: ultra: a new check and agent instructions
Lands: the owner

3. Check a screen in one call
Gives: one command per screen with images and every check of "accessible and responsive by default".
Blocked by: the closing security scan of the framework refactor
Done when:
- four widths, text at 200 %, contrast, labels, target size, no sideways scrolling, nothing hidden behind a fixed menu, light and dark
- a planted fault per check turns it red
- a screen without this check is refused
Route: ultra: a new check
Lands: the owner

4. A designer that reads a sketch and reuses first
Gives: one skill, `design`, instead of `adopt-design`: recognise, read back, search, name the origin (reused, adjusted, new), build, look, report.
Blocked by: piece 2
Done when:
- three to five trial tasks meet demands written down beforehand
- `new-screen` and `new-component` point to it
- the reviewer looks along with images, so the designer does not judge its own work
Route: ultra: a skill
Lands: the owner

5. The trial screen, in today's look
Gives: one complete work screen with example data, from sketch to working.
Blocked by: pieces 3 and 4
Done when:
- it passes the check of piece 3, and a test does the main task with the keyboard alone
- the origin of each part is right
Route: full
Lands: the owner

6. Make the look adjustable
Gives: an app can set the values of each component.
Blocked by: piece 3
Done when:
- an app starts with a working example of how to override a value
- computed styles and images show no visible difference with before
- button, panel, card and layout have at most ten values each, the other components at most six; what proves unneeded is dropped first
- a change of BaseUI that silently alters the default look turns a check red
Route: ultra: core and a new check
Lands: the owner

7. The owner's colors, typeface and shapes
Gives: the new default look, light and dark.
Blocked by: piece 6
Done when:
- contrast and the other checks are green, with the changes under "Where the design and the template clash"
- the typeface is served by the app itself, with its licence; the spec semantische-tokens, which says the template ships no font file, changes along
- the catalogue shows with each component what it is for (the line of piece 1), and the owner approves the catalogue
Route: full
Lands: the owner

8. A menu on top or on the side
Gives: an app picks one at the start and can switch later. The side menu collapses, has groups and counters, and the profile at the bottom.
Blocked by: piece 7
Done when:
- the same screens work in both menus without a change in a screen file
- at most five places on top, the rest under "More"
Route: full
Lands: the owner

9. Fetch a page of a table with a total
Gives: a table asks for a page number and gets its rows and the total; a list keeps its cursor.
Blocked by: the closing security scan of the framework refactor
Done when:
- the security suite proves that the total and the pages never count or show a row this user may not see, with search and filters
- counting stops at 10,000; above that the answer says "more than"
- a page that no longer exists gives the last one that does; a row added while paging may shift and show on two pages, which is accepted
- R-CODE-09 says: lists with "Load more", tables and data galleries with page numbers
Route: ultra: a rule and what a user can see
Lands: the owner

10. Page through a table and a data gallery
Gives: page numbers with "1 to 6 of 18"; on a phone "Page 2 of 12" with previous and next.
Blocked by: pieces 7 and 9
Done when:
- the page is in the address, so the back button and a shared link work, the same on every width
- the account list, the file list and the output of `pnpm new:resource` use it
- it works with the keyboard alone, and a screen reader hears the new range
- ticked rows stay ticked over pages; export gives the visible page and its button says so
Route: ultra: it changes how account and file rows are fetched and counted
Lands: the owner

11. The trial screen in the owner's design
Gives: the first complete screen in the new look, with the components it needs: heavy card, stock bar, pills.
Blocked by: pieces 5 and 8
Done when:
- it passes the check of piece 3, and a test does the main task with the keyboard alone
- the owner approves the screen
Route: full
Lands: the owner

12. A designer with an intake
Gives: at the start of an app two or three truly different directions of the same screen, each with one own idea and its price, and advice on the menu.
Blocked by: pieces 4 and 11
Done when:
- the owner finds the directions really different and would pick one
- direction and menu go in the style book; after that it does not ask about style again unless asked
- the intake can be skipped, and then the base holds
Route: ultra: a skill
Lands: the owner

13a. Bottom menu on the phone
Gives: the same bottom menu for both menu kinds: four places at most, or three and "More".
Blocked by: piece 8
Done when:
- everything of "accessible and responsive by default" holds, also with the fixed menu
Route: full
Lands: the owner

13b. Table as cards on the phone
Gives: a table becomes cards on a phone, and its skeleton with it.
Blocked by: pieces 10 and 13a
Done when:
- everything of "accessible and responsive by default" holds
- sorting goes through a select, ticking through a "Select" button
Route: full
Lands: the owner

14. A second theme
Gives: Rust (in code `calm`), light and dark, beside the default look: proof that two themes work in one app. The dark version is made here and judged by the owner. It replaces the two old sample themes.
Blocked by: pieces 7, 13a and 13b
Done when:
- the same screens stand in both looks, and switching touches no screen file
- contrast is green in both, light and dark
Route: full
Lands: the owner

15. The exam
Gives: proof that it stays one app over many screens.
Blocked by: all pieces
Done when:
- five fresh agents build five screens after each other in one app with its own direction, and no two components do the same
- later agents find and use the components of earlier ones
- another style, the other menu and an update each change no screen file
- each screen passes the check of piece 3, and the main task works with the keyboard alone and with a screen reader
- a failure is repaired at its cause, and the exam is done again
- the owner says: this is one app, and it has character
Route: full
Lands: the owner
```

Pieces 1, 3 and 9 can start together. Piece 6 can run beside 2 and 4. After 7, pieces 8 and 10 can run side by side. Since piece 13b a table is cards on a phone; `cards={false}`, for columns that people compare, and a `Table` without `cards` still scroll inside their own frame. The button that ends ticking on a card says "Cancel", as it clears the ticks.

## Points of the owner after seeing the new look

Of 31 December 2026. Pieces 16 to 20 come after piece 10 and before 12: the default look may still change now, and no longer after the first real app; and pieces 12 to 15 build on these components.
The owner said yes to this order on 31 December 2026. Each piece still starts with its own plan card.

Each point has one place. **Base** is the design itself, in `src/core/web`: every app gets it. **Rule** is for whoever designs or builds a screen: in the skill `design`, or in the component when that can hold it.
**Repair** is a fault in a component that exists.

| # | Point of the owner | Today | Kind | Piece |
|---|---|---|---|---|
| 1 | A real tab container; now it is buttons or pills that switch a page or section | `Tabs` works as tabs, but draws each tab as a button | base and rule | 19 |
| 2 | The dropdown as in the design, one styled one that is always used | `Select` is the native one, so the browser draws its list | base and rule | 18 |
| 3 | Pressing a large button shrinks it too much; for small ones it is fine | every button shrinks to 96 % | base | 17 |
| 4 | A click on the logo goes to home | the name of the app is text in both menus | base | 16 |
| 5 | Search above a table or gallery always lines up with what stands beside it, also with a hint or a message below it | `ListToolbar` lines up the bottoms, so a hint pushes the field up | repair | 16 |
| 6 | Actions in a table row are an icon, or three dots that open when they are no standard action; not written out | the account list has a button "Actions for (name)" | base and rule | 19 |
| 7 | Less space between radio buttons | each row is as high as a field, with a gap on top | repair | 16 |
| 8 | An animated skeleton while loading | the text "Loading…" | base and rule | 20 |
| 9 | A field with a button beside it feels as one; an icon, no text | the button "Clear choice" stands loose beside the field | base and rule | 18 |
| 10 | "Choose a file" lines up | the content of the field stands too high | repair | 16 |
| 11 | Messages move more when they come and go, and may have a timer | they appear and disappear at once; success goes after 5 seconds, an error stays | base | 20 |
| 12 | The accordion lines up, and its heading does not act as a button | each heading is a button with its own shape, which clashes with the frame | base | 19 |

Compared with the owner's design on 31 December 2026. Points 1, 2, 6, 7, 8, 9 and 12 are already right there: the code follows the design. Points 3, 4, 10 and 11 change in the design too, and
point 5 gets an example there; the owner changes it. Look at the design again at the start of each piece. In the design every row action is behind the three dots, also edit and delete; the owner
chose with the card of piece 19: the most used action an icon, the rest and delete behind the dots.

What becomes a rule, for the skill `design` unless a component holds it:

- Tabs switch between parts of one page. Pills filter or choose. A button does something. A link goes somewhere.
- Actions in a table row: an icon for a clear first one, the rest and delete behind three dots. `RowActions` holds this.
- What belongs to one field (clear, show, search) stands inside that field, as an icon with a name.
- A list, table or card that loads shows its own shape as a skeleton; a button that works shows it is busy.
- One dropdown for every choice from a list; the native one only inside the kit.

```text
16. What stands crooked
Gives: points 4, 5, 7 and 10: the logo goes home, search and filters stand in line, radio buttons stand closer, the file field is straight.
Blocked by: piece 10
Done when:
- labels and fields of search, filters and sorting start on one line, with a hint, with a message and on every width where they stand side by side
- a tap target stays 44 pixels with radio buttons closer together
Route: full
Lands: the owner

17. A toolkit that is easy to adjust
Gives: an app sets what is still fixed: how see-through the top menu is, the stripes and height of the bar, how much a button shrinks, and how many items stand before "More". The catalogue lets you
change color, rounding and space live and gives the lines for the theme. Point 3: a large button shrinks less by default.
Blocked by: piece 16
Done when:
- each of the four is set in one place outside the core, with an example
- what the catalogue gives, pasted in the theme, looks the same
Route: ultra: core and the check on the default look
Lands: the owner

18. A field as one
Gives: points 2 and 9: one styled dropdown for every choice from a list, and a field with its button inside.
Blocked by: piece 16
Done when:
- keyboard, screen reader, phone and forms work as with the native one; typing a letter finds an option
- in a browser that supports the customizable select, no screen shows a list drawn by the browser, also not on a phone; elsewhere the browser's own list still opens and works
- the picker with search and the password field use the same shape, with an icon that has a name
Route: ultra: it is in every form, also sign-in and account management
Lands: the owner

19. Tabs, folding parts and row actions
Gives: points 1, 6 and 12: tabs with a line that slides along, an accordion that is one whole, row actions as an icon or three dots, and the rules above in the skill.
Blocked by: piece 10
Done when:
- tabs, pills and buttons can be told apart at a glance in the catalogue
- the account list and the file list use the component for row actions, and a test does an action with the keyboard alone
Route: ultra: a skill
Lands: the owner

20. Loading and messages
Gives: points 8 and 11: skeletons in the shape of a list, table or card, and messages that slide in and out with a visible timer. The rule on skeletons goes into the skill `design` with it.
Blocked by: piece 17
Done when:
- nothing jumps when the content comes; a fast answer shows no flash of a skeleton
- a screen reader hears "Loading" once
- the timer waits while the mouse or the focus is on the message
- with less motion asked for, nothing moves
Route: ultra: a skill, and core that every screen uses
Lands: the owner
```

Chosen for piece 18: the phone shows the styled dropdown too (spec [field-as-one](../../template/specs/field-as-one.md)). Chosen for piece 20: an error message stays until it is closed, because someone
who reads slowly can miss it; only a fourth error at the same time pushes out the oldest (spec [loading-and-messages](../../template/specs/loading-and-messages.md)). Chosen for piece 12: the directions stand on a sketch page, not as real screens in the app; each app may skip it
(spec [design-directions](../../template/specs/design-directions.md)).

## Releases to the starter

After 2, after 11 and after 14. None between 7 and 11: `main` then has the new colors with the old menu. The release after 11 also waits for 10, so that the first real apps start with page numbers and
need not rebuild their API, and for 16 to 20, so that their look does not change afterwards. Every update text names the components, options and values that are new or changed; the one after 11 also says per component
what an app has to look at.

## What was decided

By the owner on 30 December 2026:

- **New component:** the designer makes it, calls it "new", and the owner decides in the PR. Only for the whole layout of an app it asks beforehand. This changes R-UI-03, in piece 4.
- **Values per component:** at most ten for button, panel, card and layout, six for the others. This changes R-UI-01, in piece 6.
- **Table on the phone:** sort through a select, tick through a "Select" button.
- **Style ladder:** its part on own components and style goes into the style book ([style-book](../../template/specs/style-book.md)), the rest lapses.
- **Who lands the style book:** the owner, every PR that changes it, so every new own component.
- **Good examples:** point to real screens and say what is good about them; no pictures. Only the owner calls a screen a good example.
- **Two components that do the same:** the agent finishes its own work and reports it; merging is separate work after the owner's yes.
- **Paging:** lists have "Load more"; tables and data galleries (the same data as blocks) have page numbers. The photo gallery keeps "Load more", as in the design.

Later:

- **Themes** (31 December 2026): one other theme is enough as proof, Rust; Koffiebar and Dossier are not built. On 2 January 2027: it replaces the two old sample themes.

## Where the design and the template clash

Measured on 30 December 2026. Text needs a contrast of 4.5, icons and bars 3.

| What | What we do | Piece |
|---|---|---|
| Side menu as a drawer on the phone | not taken over: the owner later chose the same bottom menu | 13a |
| Text of 11, 12, 13 and 15 pixels | not taken over: the smallest size of the template is 14 | 7 |
| White counter on orange in the collapsed side menu (3.9) | darker surface | 8 |
| Purple in dark, on a card (2.75) | slightly lighter | 7 |
| Light glow on the heavy card (white on it: 1.8) | taken over, no text on it; checked at 320 wide and at 200 % text too | 11 |
| The highlight on the rust-brown button (white on it: 4.3) | a smaller highlight | 14 |
| See-through menu above moving content | taken over when text stays readable on every background, otherwise denser | 8 |
| Typefaces from Google | served by the app itself | 7 |
| Swipe actions and the button on the edge of a row | later; until then the actions are in the "More options" menu | none |

The design does not show tablets, text at 200 %, account management, the second sign-in step, "More" in the menu, and dark for most screens. That is derived, and the owner sees it at the approval of
pieces 7 and 11.
