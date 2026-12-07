---
status: approved
namespace: text-link
template: mini
scope: functionele-ui
---

# TextLink: a text link in the kit

## Goal

A standalone link within the app ("Naar Mijn account", "Terug naar accounts") looks like a link and follows the kit,
so that features no longer use a bare router `<Link>` without styling (review 2026-12-01, `no-text-link-component`,
decision B6: yes).

## Roles and who sees what

n/a — a presentational component without its own permissions; whoever sees the page sees the link. The route behind it
keeps its own guard. The catalogue example is on the existing admin route `/design-system` (R-WEB-08).

## Routes and error codes

n/a — no API route, permission, error code, migration, provider or dependency.

## Copy the shape of

- `src/core/web/ui/nav-link.tsx` — internal navigation through the router with `href` (core does not know the app's
  typed routes), ordinary browser handling on a modified click, `target` or `download`. TextLink shares that click handling.
- `src/web/features/design-system/page-examples.tsx` — place and shape of the catalogue example (`ButtonSection`).

## Acceptance criteria

- **text-link/AC-1** — Given `<TextLink href="/account">Naar Mijn account</TextLink>`, when it renders, then there is
  exactly one link with that accessible name and `href="/account"`. Test: `src/core/web/ui/text-link.test.tsx`
- **text-link/AC-2** — Given an ordinary left click, the router navigates to `href` without a full reload
  (the default action is prevented). The browser handles the click itself on Ctrl/Cmd/Shift/Alt, another mouse button, any
  `target` other than `_self`, or `download`. A passed `onClick` always runs first; if it calls `preventDefault`,
  the router does not navigate. Same behavior as NavLink, through one shared click handling.
  Test: `src/core/web/ui/text-link.test.tsx`
- **text-link/AC-3** — The recipe (`textLinkClasses`) gives the link an underline (not only color, WCAG 1.4.1), the
  kit's focus ring, `inline-flex items-center min-h-control` and `self-start` (does not stretch in a flex column).
  Test: `src/core/web/ui/text-link.test.tsx`
- **text-link/AC-4** — The link color `--primary` reaches 4,5:1 on `--background` and on `--card`, in light and dark, also in
  the example themes. Test: `test/ui/contrast.test.ts`, `test/ui/contrast-themas.test.ts`
- **text-link/AC-5** — TextLink is in the barrel `src/web/ui/index.ts` and has an example on `/design-system`
  (section Acties, `example-text-link`). Test: `src/web/features/design-system/text-link-example.test.tsx`
- **text-link/AC-6** — In the browser the example on `/design-system` is at least 44 px high (measured with
  `boundingBox`, R-UI-06) and narrower than the section around it (does not stretch), at 375 and 1280 px. Test: `e2e/text-link.spec.ts`
- **text-link/AC-7** — The confirmation page of a new email address shows "Naar Mijn account" as a TextLink (underlined,
  `href="/account"`). Test: `src/web/features/account/account-deel2.test.tsx`

## Reuse and UX

- Existing components: the click handling of NavLink; tokens `--primary`, `--ring`, `min-h-control`. No new token.
- States per screen: n/a — a link has no loading or error state; hover thickens the underline.
- All visible text verbatim: no fixed text in the component; the caller passes the link text. Catalogue:
  "TextLink" (title), "Een link naar een andere pagina binnen de app. Voor een actie gebruik je Button." (explanation),
  "Naar Mijn account" and "Terug naar accounts" (examples).
- Focus order and keyboard: plain `<a href>`: Tab reaches it, Enter follows it; focus ring visible.
- Use: TextLink for a standalone link to a page, `Button asChild` with a link if it is a primary action,
  NavLink only in the navigation. This rule goes into `docs/ui-kit-basics.md`; a fragment in
  `docs/template-changelog.d/`.

## Data changes (with grants)

n/a — no table or migration; only a web component.

## Open questions

- **OV-1 ✅ decided** — New component or a `link` variant of Button? Owner decision (B6, 1 December 2026): a
  TextLink component through the skill nieuw-component.
- **OV-2** — Also a lint rule that forbids a bare router `Link` in `src/web/features`? Recommendation: not in this PR;
  a lint rule is a safeguard and falls outside the UI scope (R-WORK-18). As a roadmap proposal to the owner.
- **OV-3** — Inline in running text (without 44 px)? Recommendation: not now; R-UI-06 demands the touch target. TextLink is a
  standalone link; an inline variant only on a concrete app need.
