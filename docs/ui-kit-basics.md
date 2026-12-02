# UI-basiselementen gebruiken

De uitbreiding volgt [de goedgekeurde spec](template/specs/ui-kit-basics.md). Importeer componenten via
`src/web/ui/index.ts`; de voorbeelden staan op de bestaande, beveiligde `/design-system`-route.

## Invoervelden

- `Textarea` gebruikt dezelfde inputtokens als Input. Geef domeinlimieten vanuit het schema/de app door.
- `Checkbox` heeft een klikbaar `label` en native booleansemantiek. Arrayselectie en een `indeterminate`-prop vallen buiten deze API;
  DataTable zet de DOM-eigenschap zelf voor 'alles selecteren' (`src/core/web/ui/data-table.tsx:71`).
- `RadioGroup` krijgt `label`, `value`, `options` en `onValueChange`. Native radios verzorgen selectie en toetsenbediening.
  `description` en `error` worden aan elke optie gekoppeld. De ref wijst naar de eerste niet-uitgeschakelde optie.
- Gebruik binnen `Form` de bestaande `useZodForm`. `FormField` bindt stringvelden, inclusief Textarea;
  `FormCheckboxField` bindt uitsluitend booleanvelden en `FormRadioGroupField` uitsluitend stringvelden.
  Geef passende defaultwaarden door. Een ontbrekende of ongeschikte default veroorzaakt een assertion, geen stille lege waarde.
- Reset en schema-/serverfouten blijven via RHF lopen. `Form.fieldForCode` koppelt de serverfout en focust het veld of groepsanker.

Bronnen: `src/core/web/ui/form.tsx:126`, `src/core/web/ui/form-checkbox-field.tsx:15`,
`src/core/web/ui/form-radio-group-field.tsx:15`, `src/web/features/design-system/ui-basics-examples.tsx`.
Additieve acceptatietests: `src/core/web/ui/form-controls.test.tsx`. Bestaande tests blijven ongewijzigd.

## Status en leegte

`StatusBadge` presenteert aangeleverde tekst met `tone="neutral"`, `accent` of `destructive`.
De tekst-/vlakparen zijn dezelfde als de bestaande contrasttest voor muted, accent en destructive Button,
in licht en donker (`test/ui/contrast.test.ts`). Core kent geen accountstatussen.

`EmptyState` heeft `title`, optionele `description` en `action`. De app beslist over toegang tot de actie.
Gebruik `AsyncView.emptyContent` voor deze samengestelde weergave, naast `isEmpty`; zonder custom inhoud
blijft `emptyText` gelden. Loading/error/retry blijven in AsyncView. Een fout bij een bevestiging (ConfirmDialog `error`)
en een mislukte volgende pagina: [ui-kit-correctheid.md](ui-kit-correctheid.md).

## Busy acties

`Button.busy` en `busyLabel` tonen de actie in uitvoering. `aria-disabled` bewaart focus;
capturehandlers weigeren click en Enter/Space voordat de actie of native submit/navigatie kan plaatsvinden.
Ook `asChild` behoudt zijn element tijdens de labelwissel. Geef een geschikt aangeleverd busy-label door,
ook wanneer de gewone knop uitsluitend een pictogram heeft. Native `disabled` blijft beschikbaar.

Wanneer welke: `busy` voor een knop die zelf een asynchrone actie start en daarna focus houdt (opnieuw versturen, meer laden, bevestigen);
`disabled` als een voorwaarde voor de actie ontbreekt. De verzendknop van `Form` blijft `disabled` tijdens verzenden
(R-WEB-04, vastgelegd in `src/core/web/ui/form.test.tsx:66`).

Ook `Button asChild disabled` weigert activering en meldt `aria-disabled`, zonder het linkelement of label te vervangen.
Click, Enter/Space en de middelste muisknop worden bij `disabled` en `busy` vóór parent- en kindhandlers geblokkeerd.
Na herstel werken de gewone handlers weer; `disabled` alleen toont geen busy-label. Regressies:
`src/core/web/ui/button-disabled-link.test.tsx`.

Menu-items ondersteunen `busy`, `busyLabel` en `disabled`. Busy blijft focusbaar; disabled wordt door
Radix overgeslagen. Beide weigeren selectie en sluiten het menu niet. De caller beëindigt busy,
bijvoorbeeld bij succes of fout; de kit doet geen automatische retry, timer of toast.

Voorbeelden: `src/web/features/design-system/ui-basics-examples.tsx`. De voorbeeldquery in `queries.ts`
levert uitsluitend lokale fictieve data; er zijn geen nieuwe API-aanroepen of rechten.

## Links

`TextLink` is een zelfstandige link naar een pagina binnen de app ("Naar Mijn account"): onderstreept, met focusring en
44 px aanraakdoel, via de router (`src/core/web/ui/text-link.tsx`, [spec](template/specs/text-link.md)). Is de link een
hoofdactie, gebruik dan `Button asChild`; `NavLink` hoort alleen in de navigatie. Geen kale router-`Link` in een feature.

## Acceptatiebewijs

| Criteria | Testpad |
|---|---|
| AC-1 t/m AC-5: bestaande binding, textarea, boolean, radio, schema-/serverfout, default en reset | `src/core/web/ui/form-controls.test.tsx`, bestaande `form.test.tsx` |
| AC-6/7: aangeleverde badgetekst, EmptyState met/zonder actie en AsyncView-fallback | `src/core/web/ui/empty-state.test.tsx`, bestaande `async-view.test.tsx` |
| AC-8: focus, dubbele activering, asChild-capture/naam, submit, menu en herstel | `src/core/web/ui/button-busy.test.tsx`, `src/core/web/ui/dropdown-menu-busy.test.tsx` |
| AC-6/9/10: alle tonen en voorbeelden, native Space/pijltjestoetsen, mobiel/desktop, licht/donker, CSP en axe | `e2e/ui-kit-basics.spec.ts`, `check:catalogus`, bestaande `test/ui/contrast.test.ts` |

De tabel beschrijft de testdekking; de werkelijke uitslagen en gevalideerde commit staan in de bouw-PR.

## Typografie en layout

Spec: [typografie-en-layout](template/specs/typografie-en-layout.md). In `features/` komen typografie en kleur uit deze
componenten, niet uit utility-klassen; layout-klassen mogen blijven.

- `Text` voor lopende tekst: `as` (`p`, `span`, `div`), `size` (`sm`, `base`), `tone` (`default`, `muted`) en `weight`
  (`normal`, `medium`). Native props zoals `aria-live` gaan door (`src/core/web/ui/text.tsx`).
- `Heading` voor koppen binnen een scherm, `level` 2 t/m 4. De enige `h1` blijft `PageTitle`/`PageHeader`;
  `Section` gebruikt `Heading level={2}` (`src/core/web/ui/heading.tsx`, `src/web/ui/section.tsx`).
- `Stack` (verticaal) en `Inline` (horizontaal, loopt door op smalle schermen) delen één afstandsschaal `xs`–`xl`
  (`src/core/web/ui/stack.tsx`, `src/core/web/ui/inline.tsx`). `Container` bestaat nog niet.

Let op: `Text` zet standaard `text-base` en `text-foreground`. Binnen een gekleurde container (zoals een `Notice` met
`tone="error"`) kies je dus een expliciete `tone`, of laat je `Text` weg. Tailwind preflight haalt de opsommingstekens
van `Stack as="ul"`/`"ol"` weg; Safari/VoiceOver kan dan de lijstsemantiek laten vallen.

Voorbeelden: `src/web/features/design-system/typography-examples.tsx`. Bewijs per criterium: de tests met
`typografie-en-layout/AC-*` in de naam.

## Thema en tokens

Spec: [semantische-tokens](template/specs/semantische-tokens.md). Een app overschrijft alleen semantische tokens, in
`src/web/styles/theme.css` (geïmporteerd ná de core-index, `src/web/styles/app.css:2-3`); de standaard staat in
`src/core/web/styles/semantic.css`. Elk token met klasse, standaard, app-waarde en `bestand:regel`:
`node scripts/kit/feiten.mjs tokens` (een naam in `theme.css` die niet in `semantic.css` staat: `onbekend`, vaak een
tikfout; een override van een token zonder groep, zoals `--radius`: `overig`). Zichtbaar in de sectie "Tokens" op `/design-system` (`src/web/features/design-system/tokens-examples.tsx`), met
`TokenSwatch` en `TypeSample` uit `src/web/ui`; die zijn alleen voor de catalogus.

- Lettertype: `--font-family-sans` en `--font-family-mono` (standaard de systeemstack). Tekstschaal: `--type-{sm,base,lg,xl,2xl}`
  met `--type-*-leading`. Gewicht: `--weight-{normal,medium,semibold}`. Andere maten en gewichten (`text-xs`, `text-3xl`,
  `font-bold`, `font-serif`) bestaan niet: `src/core/web/styles/index.css` reset ze in `@theme`. Meer nodig? Stel een
  variant voor.
- Dichtheid: `--density-space` is de basis van alle afstanden en maten (`p-4`, `gap-2`, `w-*`, `size-*`: 4 × de basis bij
  `p-4`); `--density-control` is de hoogte van bediening en moet een lengte zijn (`rem` of `px`), anders vervalt de
  ondergrens. `--control-h` (`src/core/web/styles/components.css:9`) houdt die op minstens 44 px.
- Eigen lettertype: zet het woff2-bestand met zijn licentiebestand (`LICENSE*` of `OFL*`) in `src/web/styles/fonts/`,
  declareer `@font-face` in `theme.css` met een relatieve `url()` en `font-display: swap`, en zet de familie vóór de
  systeemstack in `--font-family-sans`. Alleen lettertypen waarvan de licentie zelf hosten toestaat (bijvoorbeeld OFL 1.1
  of Apache 2.0); de PR noemt lettertype, versie en licentie. Geen externe URL of CDN-`@import` (de CSP staat dat niet toe).
  Een woff2 onder 4 KB zou Vite als `data:` inlinen, wat de CSP blokkeert.
- Status: `--success`, `--warning` en hun `-foreground` (`src/core/web/styles/semantic.css:20-23`, donker `:81-84`), als
  `bg-*`, `text-*` en `border-*`. Ze werken als tekst op `--background`/`--card` én als vlak met de voorgrond; een eigen
  waarde moet in licht en donker 4,5:1 halen (`test/ui/contrast-status.test.ts`). `StatusBadge` en `Notice` hebben de
  tonen `success` en `warning`; `Notice` geeft daarbij `role="status"`, alleen `error` is `role="alert"`.
- Lagen: `z-sticky` < `z-dropdown` < `z-overlay` < `z-modal` < `z-toast` (`--layer-*`, `src/core/web/styles/components.css:62-66`).
  Een `<dialog>` staat in de top layer en heeft geen z-index nodig; de skiplink gebruikt `focus:z-toast`.
- Beweging: `duration-fast` (150 ms, ook de standaard van `transition-*`), `duration-normal` (200 ms), `ease-standard` en
  `ease-out` (`--motion-*`, `src/core/web/styles/semantic.css:58-61`); `ease-in` en `ease-in-out` bestaan niet. Bij
  `prefers-reduced-motion` zet de globale regel in `src/core/web/styles/index.css` elke overgang op 0 s (er start dan
  geen) en elke animatie op 0,01 ms, ook als een app langere duren zet. Kale getallen (`z-50`, `duration-200`) horen niet in de kit
  (`test/ui/semantische-tokens-3b.test.ts`, AC-15).

### Componenttokens

Spec: [app-thema](template/specs/app-thema.md), deel A. Vorm en kleur van de eerste set (Button, de invoervelden, Card,
Dialog, Table, StatusBadge, Tabs, Notice, Toast) komen uit tokens `--<component>-<eigenschap>` in
`src/core/web/styles/components.css:6-57`, hooguit zes per component; de standaard verwijst naar een semantisch token of is
een letterlijke waarde (schaduw, randdikte `1px`), zodat de uitstraling zonder override gelijk blijft. Klassen: via
`@theme inline` waar Tailwind een namespace heeft (`rounded-button`, `shadow-card`, `font-badge`, `px-button-x`,
`max-w-dialog`, `src/core/web/styles/index.css:90-109`), anders `@utility` (`border-button`, `case-button`,
`bg-control`/`text-control`, `border-card-width` omdat `border-card` de kaartkleur is; `index.css:151-202`).
`cn()` kent die klassen (`src/core/web/ui/cn.ts`), zodat `px-0` of `rounded-tabs` erna wint.

- Een app overschrijft een componenttoken in `theme.css` op `:root, [data-app-theme]`, niet alleen `:root`: een token met
  `var()` wordt uitgerekend op het element waar hij staat, en zo rekent hij ook binnen een thema op een deelboom mee.
- Ondergrenzen: `--control-h` blijft `max(var(--density-control), 2.75rem)`; de focusring krijgt het invoertoken
  `--density-focus-ring` (`semantic.css:57`) met `--focus-ring-width: max(var(--density-focus-ring), 2px)`. Een
  kleurtoken van een component bestaat als paar `--<component>-bg`/`-fg` en haalt 4,5:1
  (`test/ui/contrast-componenttokens.test.ts`).
- `--button-shadow` staat standaard op `none`. Zolang een knop focus heeft, vervangt de focusring de schaduw; een
  app-schaduw is dan even weg, de focusring nooit (`@utility shadow-button` in `src/core/web/styles/index.css`).
- De lijst met standaard en berekende waarde staat in de sectie "Componenttokens" (tabblad Basis) op `/design-system`
  (`src/web/features/design-system/component-tokens.ts`).

Bewijs: `test/ui/componenttokens.test.ts` (grens van zes, brontest per recept, geen `--p-*` als doel, nulmeting van de
tokens), `test/ui/contrast-componenttokens.test.ts`, `test/ui/componenttokens-catalogus.test.ts` en
`e2e/app-thema.spec.ts` (berekende stijl tegen de nulmeting `e2e/fixtures/app-thema-baseline.json`).

### Rail op de kit

Spec: [app-thema](template/specs/app-thema.md), deel B. In `src/core/web/ui` en `src/web/ui` meldt de lintregel
`rails/klassen-kit` (`rails/eslint/klassen-kit.mjs`, aangezet in `eslint.config.js`) per klasse in `className`, `cn(…)`,
`cva(…)` en een constante die daarin gelezen wordt: een arbitrary value (`w-[13rem]`, `bg-[var(--x)]`), de vorm
`border-(--x)`, een hex- of oklch-kleur, `!` en `dark:`; ook een `style` met een vaste waarde. Arbitrary variants
(`[&_svg]:size-4`, `data-[state=open]:`) en een `style` met alleen berekende waarden mogen. Een maat die de kit nodig
heeft, wordt een token met een klasse via `@theme` of `@utility` (zoals `w-dialog-modal` en `fill-qr-dark`,
`src/core/web/styles/index.css:232-262`); een bestaande overtreding gaat alleen via de ratchet (`eslint-suppressions.json`),
nooit via een lijst in de regel. Bewust buiten bereik (de spec noemt alleen deze drie dragers): klassen uit een ander
bestand of een functie, `clsx`/`twMerge` direct, `cn`/`cva` onder een andere naam, props als `xxxClassName` en een `style`
uit een variabele; de review blijft daar de grens. Bewijs: `test/rails/eslint-klassen-kit.test.ts`.

### App-thema's

Spec: [app-thema](template/specs/app-thema.md), deel C. Een app-thema is een blok `[data-app-theme='<naam>']` in
`src/web/styles/theme.css` (semantische tokens en componenttokens), optioneel met een donker blok
`[data-app-theme='<naam>'][data-theme='dark'], [data-theme='dark'] [data-app-theme='<naam>']`. Licht/donker blijft een
eigen as: elk thema werkt in beide.

- Register: `src/web/styles/themes.ts` met `defineThemes({ <naam>: { label } })` (naam in kebab-case,
  `src/core/web/lib/theme-register.ts`). `src/web/main.tsx` geeft het aan `applyStoredTheme(themes)`; core importeert het
  register niet. Register en blokken moeten gelijk zijn en een blok zet alleen bestaande tokens (`test/ui/themas.test.ts`).
- Hele document: `setAppTheme(naam | null, themes)` uit `src/core/web/lib/theme.ts` zet `data-app-theme` op `<html>` en
  bewaart de keuze onder `app-thema` (los van `thema` voor licht/donker); een onbekende of verwijderde naam valt terug op
  geen thema. De template levert geen kiezer voor eindgebruikers.
- Deel van de app: `<ThemeScope theme="…">` (`src/core/web/ui/theme-scope.tsx`), een `div` met `display: contents`.
  Componenttokens rekenen binnen de scope opnieuw met de semantische tokens van dat thema; semantische tokens die het
  scopethema niet zet, erven van het document. Een componentoverride van het documentthema geldt niet binnen een scope met
  een ander thema: daar gelden de standaard uit `components.css` en de overrides van het scopethema. Meldingen
  (`ToastProvider`) staan buiten elke scope en volgen het documentthema; het menu van `DropdownMenu` ook, omdat het via een
  portal in `<body>` staat (`src/core/web/ui/dropdown-menu.tsx:28`). Een `Dialog` blijft in de scope (native `<dialog>`).
- Meegeleverd: `strak` (hoekig, geen schaduw) en `zacht` (ronder, zachtere schaduw, getinte achtergrond). Een app haalt ze
  weg of vervangt ze; de unit-tests eisen geen namen, de e2e AC-14 en AC-16 in `e2e/app-thema.spec.ts` rekenen wel met
  deze twee en gaan dan mee. Elk kleurpaar haalt het contrast in elk thema, licht en donker (`test/ui/contrast-themas.test.ts`).
- Op `/design-system` staat boven de tabbladen een kiezer "Thema" die de voorbeelden in een `ThemeScope` toont (niet
  bewaard; `<html>` verandert niet). Zonder thema's in het register is er geen kiezer.

Bewijs: `src/core/web/lib/theme-app.test.ts`, `test/ui/themas.test.ts`, `test/ui/contrast-themas.test.ts` en
`e2e/app-thema.spec.ts` (AC-14, AC-16).

Een ontwerp overnemen (HTML-bestand, URL, afbeelding of niets): de skill `ontwerp-overnemen`
(`.claude/skills/ontwerp-overnemen/SKILL.md`, spec [ontwerp-overnemen](template/specs/ontwerp-overnemen.md)). Zonder referentie
blijft de bestaande stijl de basis; met een referentie meet `node scripts/kit/ontwerp-meten.mjs <bron> --naam <naam>`
screenshots op 375 en 1280 px en de berekende stijlen (`oklch`, `rem`) naar `.runner-output/ontwerp/<naam>/` (door git
genegeerd; exitcode 3 zonder Chromium). De vertaling naar tokens en componenten staat in `docs/ontwerp/<bron>.md`, volgens
[het sjabloon](ontwerp/_template.md). Daarna toetst de reviewer in Modus UX (`.claude/agents/reviewer.md`) de screenshots
uit `uxScreenshot(page, testInfo, naam)` (`e2e/support/ux.ts`, 375 en 1280 px, in de uitvoermap van de test) aan een
UX-checklist en aan dat mappingdocument.

Bewijs: `test/ui/semantische-tokens.test.ts`, `test/ui/semantische-tokens-3b.test.ts`, `test/ui/contrast-status.test.ts`,
`e2e/semantische-tokens.spec.ts` en `e2e/semantische-tokens-beweging.spec.ts` (`semantische-tokens/AC-*`).
