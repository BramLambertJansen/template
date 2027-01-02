# Recipes for the style of an app

This file is the kit's. What the app chose stands in `docs/design/style-book.md`, and the owner lands every change there. Read only the recipe you need. Accessibility wins over the look: build the nearest thing that passes and report the difference.

## Other mood

The owner wants the whole app to look different.

1. Skill `design`: with a reference (page, file, image) its sheet `adopt.md`, without one `direction.md`. "Character", "Own idea" and "Do and don't" come first.
2. Change only values of semantic tokens in `src/web/styles/theme.css`, light and dark. A screen or component that has to change along: stop and report it. A `--primary` that cannot carry the default highlight on the primary button fails the contrast test: set `--button-background-image: none` (recipe "Adjust").
3. Proof: `pnpm test:unit` (contrast) and `pnpm ui:check`.

## Extra theme

1. In `src/web/styles/theme.css` a block `[data-app-theme='<name>']` and one for dark; the name in `src/web/styles/themes.ts`, the text of its label in `themeLabels` of `src/web/copy/ui.ts`.
2. A theme only fills in other values: no screen and no component changes.
3. One line under "Character": what the theme is for. Proof as above.

## Adjust

One thing looks wrong everywhere.

1. Everywhere the same: a semantic token. In one component: its component token, on `:root, [data-app-theme]`. Both in `src/web/styles/theme.css`, never in a screen; a commented example stands above the sample themes there.
2. No token for it, and it is an own component: a variant inside it, skill `new-component`. Its row stays, unless the reason changes.
3. No token for it, and it is a component of the framework: a derived one with a name of its own, so the recipe "Own component" with its row.
4. The main menu on top (at most five parts) or on the side (more parts, or groups): `menuPlace` in `src/web/lib/nav.ts`, no screen changes; one line under "Character" says which and why.

Step 1: `--button-press-scale: 1;`, `--button-press-scale-icon: 1;` (no press; `0.96` is the old one for words), `--shell-glass-opacity: 100%;` (solid menus), `--shell-bottom-menu-height: 4.5rem;`, `--meter-height: 0.5rem;`, `--meter-background-image: none;`. Items before "More": `itemsBeforeMore` in `src/web/lib/nav.ts`. Try color, rounding, space: "Adjust the look" on `/design-system`.

## Own component

Also for a variant derived from a component of the framework.

1. Search first. Nothing fits: make it, and the owner decides in the PR. Only a layout for the whole app: propose it to the owner and wait for the yes.
2. Skill `new-component`: derive, do not fork, a name of its own. Then its row, in order of name. "Why it exists": the need in this app. "Why nothing existing was enough": the nearest component by name, and what it cannot do. One sentence each.
3. The PR calls it new. Renamed or removed: its row goes along in the same PR.

## Merge doubles

You meet two components that do the same.

1. Finish your own work, with one of the two. Report both names, their files and what is the same, in the PR and to the owner. Merge nothing yet.
2. After the owner's yes it is work of its own. One is of the framework: it stays when it does the whole job. When it does not, they are no doubles: both stay, and the row says what the framework lacks.
3. Both are own: the one with the most users stays, and what only the other could do becomes a variant inside it.
4. Move the users of the one that goes; then remove its file, export, example, test and row.

## Take in an update

After `pnpm kit:update <tag> --apply`, which leaves the style book, the own components and the theme as they are.

1. Read "What the app may have to change" in the text of the update: which components, options and values are new or changed.
2. Go through the rows: does the framework do it now? Report it as a double; do not merge it in the PR of the update.
3. A do or don't that is no longer true: report it to the owner.
4. `pnpm check:catalog` names each own component without a row or `@purpose` line: write them in this PR.
