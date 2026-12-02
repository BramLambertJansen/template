# Eén main, fouten in een bevestiging en een mislukte volgende pagina

De uitbreiding volgt [de spec](template/specs/web-kit-correctheid.md). Importeer via `src/web/ui/index.ts`.

## Eén main binnen een schil

Het ShellFrame rendert de enige `<main>`. RouteError, NotFound en CenteredCard zien met `useInsideFrame()` dat ze in een
schil staan en renderen dan een `div` (`src/core/web/ui/route-error.tsx`, `src/core/web/ui/centered-card.tsx`). Een eigen
scherm dat buiten en binnen een schil kan staan, doet hetzelfde: `const Container = useInsideFrame() ? 'div' : 'main'`.
CenteredCard binnen een schil (zoals `/email-bevestigen`) heeft geen schermvullende hoogte of eigen achtergrond.

## Fout bij een bevestiging

Geef de fout van de mutatie door aan ConfirmDialog; de dialoog toont hem zelf, met de foutreferentie bij een serverfout:

```tsx
<ConfirmDialog
  open={file !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  busy={remove.isPending}
  error={remove.error}
  onConfirm={() => {
    if (file !== null) remove.mutate(file.id, { onSuccess: onDeleted });
  }}
  …
/>
```

- Geen `<Notice>` als children en geen `reset()` bij sluiten: na sluiten telt de oude fout niet meer, ook als de dialoog
  daarna voor een ander item opent.
- Een verwachte code met een eigen tekst: `errorMessage={(error) => error instanceof ApiError && error.code === 'X' ?
  copy.… : undefined}` (`src/web/features/accounts/revoke-invitation-dialog.tsx`).
- Zet een fout nooit in een melding op de pagina zolang de dialoog open staat: onder `showModal()` is die pagina inert.

## Een volgende pagina die faalt

AsyncView houdt bij een oneindige query (`useInfiniteQuery`) de geladen rijen vast als alleen de volgende pagina faalt.
Onder de inhoud verschijnt "Meer laden is niet gelukt." met de fouttekst, de foutreferentie en "Opnieuw proberen", dat
alleen die pagina ophaalt (`src/core/web/ui/async-view.tsx`). Met `refresh` staat de fout in de verouderd-melding van
`refresh`, en ook die "Opnieuw proberen" haalt alleen de volgende pagina op. De feature hoeft niets te doen. Een mislukte
achtergrondverversing volgt nog steeds `refresh` (`docs/ui-ux-patterns.md`).

## Standaardteksten

Standaardteksten van de kit staan in `src/core/web/copy/ui.ts`: `uiTexts.noResults` (lege DataTable en Gallery),
`uiTexts.close` (Dialog, Gallery-preview), `uiTexts.clearFilters` (ListToolbar), `uiTexts.loadMoreFailed` (AsyncView).
