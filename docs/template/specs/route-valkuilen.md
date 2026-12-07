---
status: goedgekeurd
namespace: route-valkuilen
---

# Routevalkuilen dicht bij het opstarten en typen

## Doel

Drie fouten in de route-kit die nu typecheck en unit tests doorkomen, falen voortaan bij het typen, bij het laden van het contract of bij het opstarten van `createApp`: een dubbele of met core botsende route, GET- of DELETE-input die niet als querystring over kan, en `ctx.audit` in een GET-handler (review 2026-12-01, WP8; bevindingen `createapp-no-duplicate-or-reserved-path-check`, `get-input-serialization-unchecked`, `get-route-audit-runtime-500`).

## Rollen en wie wat ziet

Geen wijziging voor gebruikers: geen route, permissie, rol of scherm verandert. Het gaat om ontwikkelaars en agents die een contract of route toevoegen; zij krijgen een foutmelding in plaats van een route die stil niet werkt.

## Ontwerp

### Nu

- `checkConfig` (`src/core/api/http/create-app.ts:216`) toetst alleen of een route uit de kit komt en de partnerstap. Core registreert eerst `/dev/files/:token` (`create-app.ts:277`, GET en PUT), `/health` (`:290`), `/auth/*` (`:291`, GET en POST), `/ready` (`:295`) en `/dev/login-as` (`:298`), daarna de app-routes (`:300`). In Hono wint de eerste handler die antwoordt, dus een app-route op zo'n pad, of een tweede route met dezelfde methode en hetzelfde pad, is nooit bereikbaar. Er is geen opstartfout.
- `defineContract` (`src/core/shared/contract.ts:37`) toetst `.strict()`, het pad zonder `/api` en de permissie. De client zet bij GET en DELETE elk veld met `String(v)` in de querystring (`src/core/web/lib/api-client.ts:106-109`); de server parseert `c.req.query()`, alleen strings. Een veld als `z.number()`, `z.boolean()`, een array, een object of `.nullable()` typecheckt aan beide kanten en faalt in de echte app altijd (VALIDATION), of erger: `z.coerce.boolean()` maakt van `'false'` `true`.
- Elke handler krijgt `audit` (`create-app.ts:178`, `prepare-route.ts:90`, `partner-route.ts:102`) en `RouteContext` declareert `audit` altijd (`src/core/api/route/context.ts:37`). Een GET-route draait read-only (`create-app.ts:188`, `prepare-route.ts:99`, `partner-route.ts:112`), dus `ctx.audit` in een GET-handler geeft altijd 25006 en daarmee `INTERNAL_ERROR`.

### Straks

1. **Dubbele routes.** `checkConfig` normaliseert elk contractpad door elke padparameter (`:naam`, ook met een patroon) te vervangen door `:`. Een optionele parameter aan het eind (`/x/:id?`) telt als twee paden, met en zonder dat segment (`/x/:` en `/x`), want Hono vangt met `/x/:id?` ook `/x`. Twee routes met dezelfde methode en hetzelfde genormaliseerde pad: `createApp` gooit bij het opstarten
   `createApp: dubbele route <METHODE> <pad> (zelfde methode en pad als <METHODE> <pad van de eerste>)`.
   Dezelfde methode op een ander pad, of een ander methode op hetzelfde pad, blijft toegestaan.
2. **Gereserveerde paden.** Het eerste padsegment van een app-route mag niet `health`, `ready`, `auth` of `dev` zijn, en mag geen parameter of `*` zijn (die vangt ook de corepaden). De vergelijking is per segment: `/healthz`, `/devices` en `/authors` mogen. De lijst geldt altijd, ook als `ready`, `devLogin` of `files.devRoute` niet meegegeven is, zodat een route niet afhangt van de omgeving. Melding:
   `createApp: route <METHODE> <pad> botst met een corepad; het eerste segment mag geen health, ready, auth, dev, parameter of * zijn`.
3. **GET- en DELETE-input.** `defineContract` toetst bij `method` GET of DELETE elk veld van `input`. Toegestaan, ook achter `.optional()`, `.default()` en `.prefault()`:
   - `z.string()` met checks en formaten (bijv. `z.uuid()`, `z.email()`, `.trim()`, `.max()`), ook `z.coerce.string()`;
   - `z.enum([...])` en `z.literal()` met alleen stringwaarden;
   - `z.coerce.number()` (met checks zoals `.int()`, `.min()`);
   - een pipe of transform waarvan de invoerkant toegestaan is, zoals `z.string().transform(...)` en `z.stringbool()`;
   - een `z.union()` van alleen toegestane opties.
   Al het andere geeft bij het laden van het contract
   `<METHODE> <pad>: queryveld '<veld>' kan niet als querystring (<soort>); gebruik z.string(), z.enum(), z.coerce.number() of z.stringbool()`.
   `<soort>` is `def.type` van het eerste geweigerde knooppunt, na het uitpakken van `optional`, `default` en `prefault` en via de opties van een union (in volgorde) en de invoerkant van een pipe. Uitzonderingen: `coerce.boolean` voor `z.coerce.boolean()`; `literal` voor een literal met een waarde die geen string is. Voorbeelden: `z.number()` → `number`, `z.literal(1)` → `literal`, `z.union([z.string(), z.number()])` → `number`, `z.string().nullish()` → `nullable`, `z.preprocess(f, z.string())` → `transform`, `z.string().catch('')` → `catch`, `z.string().readonly()` → `readonly`. POST, PUT en PATCH blijven ongewijzigd.
4. **Geen `ctx.audit` in GET.** Bij een contract met methode `GET` krijgt de handler een context zonder `audit`, in beide overloads van `defineRoute` (met en zonder `prepare`) en in `definePartnerRoute`. `ctx.audit` in zo'n handler is een typefout. Ook bij het uitvoeren heeft de context van een GET-handler geen sleutel `audit`, in alle drie de paden van `createApp` (gewoon, `prepare`, partnerstap), zodat het type en de waarde gelijk zijn. Moet een lezing geaudit worden, dan is het een POST-route. DELETE, POST, PUT en PATCH houden `ctx.audit`.

Type en uitvoering van punt 4:
- `src/core/api/route/context.ts` krijgt `HandlerContext<M extends Method, Input, Services, Audit>`: `Omit<RouteContext<…>, 'audit'>` als `[M] extends ['GET']`, anders `RouteContext<…>`. Niet distributief: met een brede `M` (`Method`) blijft `audit` er, zodat generieke code in core blijft typechecken.
- De handlers in `defineRoute` (beide overloads), `bindPrepare` en `definePartnerRoute` (`PartnerHandlerContext`) krijgen die context.
- `RouteDef.handler` krijgt `HandlerContext<C['method'], …>`: met de brede `Contract` van `createApp` is dat de volle `RouteContext`, en de handler van een GET-route blijft herbruikbaar in een andere GET-route (`test/security/search-literals.int.test.ts:44`). `PartnerDef.handler` houdt de volle context. De kit wikkelt bij een GET-contract de handler van de app en haalt `audit` uit de context voordat hij die aanroept. Zo blijft `createApp` één contexttype bouwen, zonder `unsafeCast`.

Vóór de tests zet de developer deze signaturen neer (stub) in `context.ts`, `kit.ts` en `partner.ts`. Zo faalt een test op een assertie, niet op een import- of typefout.

## Datawijzigingen (met grants)

n.v.t. — geen tabel of migratie; de spec raakt alleen de routekit.

## Routes en foutcodes

n.v.t. — geen route of foutcode verandert; de nieuwe weigeringen zijn opstart- en laadfouten (`Error`), geen antwoorden aan een client.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `src/core/api/http/create-app.ts` — `checkConfig`: een opstartcontrole die gooit met `createApp:` en de betrokken sleutel in de melding.
- `src/core/shared/contract.ts` — de bestaande weigeringen in `defineContract`, met `<METHODE> <pad>:` voor in de melding.
- `src/core/shared/list-search-cursor-keys.test.ts` — een typefout als toets met `@ts-expect-error -- <namespace>/AC-n: …`.

## Hergebruik en UX

- Bestaande componenten: geen; er is geen UI.
- Alle zichtbare tekst letterlijk: de drie meldingen hierboven (ontwikkelaarsmeldingen, Nederlands zoals de bestaande in `checkConfig`).

## Acceptatiecriteria

- **route-valkuilen/AC-1** — Gegeven twee routes `GET /x/:id` en `GET /x/:slug`, wanneer `createApp` ze krijgt, dan gooit het `createApp: dubbele route GET /x/:slug (zelfde methode en pad als GET /x/:id)`. Hetzelfde voor twee routes met precies hetzelfde contractpad, en voor `GET /x/:id?` naast `GET /x`. Toets: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-2** — Gegeven `GET /x/:id` en `DELETE /x/:id`, of `GET /x/:id` en `GET /x/:id/y`, wanneer `createApp` ze krijgt, dan start het zonder fout. Toets: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-3** — Gegeven een app-route met als eerste segment `health`, `ready`, `auth` of `dev` (per geval een test, onder meer `GET /health`, `GET /ready`, `POST /auth/x`, `POST /dev/login-as`, `GET /dev/files/:token`), wanneer `createApp` hem krijgt, ook zonder `ready`, `devLogin` en `files`, dan gooit het de melding uit "Straks" punt 2. Toets: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-4** — Gegeven een app-route waarvan het eerste segment een parameter (`GET /:slug`) of `*` is, wanneer `createApp` hem krijgt, dan gooit het dezelfde melding. Toets: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-5** — Gegeven app-routes `GET /healthz`, `GET /devices` en `GET /authors/:id`, wanneer `createApp` ze krijgt, dan start het zonder fout. Toets: `src/core/api/http/create-app-routes.test.ts`
- **route-valkuilen/AC-6** — Gegeven een GET- of DELETE-contract met een inputveld `z.number()`, `z.boolean()`, `z.coerce.boolean()`, `z.array(z.string())`, `z.object({})`, `z.string().nullable()`, `z.literal(1)` of `z.union([z.string(), z.number()])` (per soort een test), wanneer `defineContract` het krijgt, dan gooit het de melding uit "Straks" punt 3 met als soort respectievelijk `number`, `boolean`, `coerce.boolean`, `array`, `object`, `nullable`, `literal` en `number`. Toets: `src/core/shared/contract-query.test.ts`
- **route-valkuilen/AC-7** — Gegeven een GET-contract met velden `z.string().trim().max(5)`, `z.uuid()`, `z.enum(['a', 'b'])`, `z.literal('a')`, `z.coerce.number().int().default(1)`, `z.stringbool().optional()`, `z.string().transform((v) => v)` en `z.union([z.literal('a'), z.literal('b')])`, wanneer `defineContract` het krijgt, dan geeft het het contract terug; en een POST-contract met `z.boolean()` en `z.array(z.string())` blijft toegestaan. Toets: `src/core/shared/contract-query.test.ts`
- **route-valkuilen/AC-8** — Gegeven een GET-contract, wanneer een handler van `defineRoute` (met en zonder `prepare`) of `definePartnerRoute` `ctx.audit` gebruikt, dan is dat een typefout; bij een POST- of DELETE-contract is `ctx.audit` er wel. Toets: `src/core/api/route/get-audit.test.ts`
- **route-valkuilen/AC-9** — Gegeven een GET-route, wanneer `createApp` de handler aanroept, gewoon, met `prepare` of met partnerstap, dan heeft de context geen sleutel `audit`; bij een POST-route wel. Toets: `src/core/api/route/get-audit.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Pad met patroonparameter `/x/:id{[0-9]+}` naast `/x/:slug`, zelfde methode | dubbel (AC-1) | — (opstartfout) |
| Statisch segment naast parameter (`GET /x/new` en `GET /x/:id`) | toegestaan; Hono kiest de statische route | — |
| Lege input `z.object({}).strict()` bij GET | toegestaan (geen velden) | — |
| Padparameter in de input van een GET (`id: z.uuid()`) | toegestaan; padwaarden zijn strings | — |
| `z.string().optional().nullable()` | geweigerd (`nullable`) | — |
| `GET /x/:id?` naast `GET /x` | dubbel (AC-1) | — (opstartfout) |
| `z.preprocess(f, z.string())`, `.catch()`, `.readonly()` bij GET of DELETE | geweigerd (`transform`, `catch`, `readonly`) | — |

## Raakt ook

- Bestaande contracten in `src/shared/contracts/` blijven geldig: hun GET- en DELETE-velden zijn strings, enums of `z.coerce.number()` (via `defineListSearch` en `pageQuery`, `src/core/shared/list-search.ts:124`, `src/core/shared/cursor.ts:15`). De bestaande unit tests en `pnpm test:db` tonen dat.
- Geen app-route gebruikt nu `ctx.audit` in een GET-handler (`src/api/routes/`).
- **App-API, brekend voor een app die het fout deed:** een app-contract met GET- of DELETE-input buiten de lijst gooit voortaan bij het laden, een dubbele of met core botsende route gooit bij het opstarten, en `ctx.audit` in een GET-handler compileert niet meer. Zulke routes werkten al niet; het changelogfragment noemt het onder "Bij een update".
- `docs/gouden-pad.md`, "Transaction boundary in the spec": één zin dat een GET read-only draait, zonder `ctx.audit` en zonder schrijven, en dat een geaudite lezing een POST is. Bij het contract: één zin met de toegestane GET- en DELETE-velden (punt 3) en de gereserveerde eerste segmenten (punt 2).
- `src/core/web/lib/api-client.test.ts:14-15` bouwt een contract met `z.number()` en `z.boolean()` buiten `defineContract` om; die test toetst alleen `String(v)` in de client en blijft ongewijzigd.
- Geen migratie, permissie, `test/security/resources.ts` of `check:migrations`.

## Buiten scope

- Een controle in `defineContract` op gereserveerde paden: `createApp` doet het al bij het opstarten.
- Een volgorde-conflict tussen een statisch segment en een parameter (`/x/new` naast `/x/:id`): geen dubbele route.
- De serialisatie in de client (`api-client.ts`) blijft `String(v)`; het contract laat geen ander type meer toe.
- Een routegenerator met UUID-id (WP7).

## Testplan

- De tester schrijft de tests uit de acceptatiecriteria vóór de bouw; de developer zet eerst de stub met signaturen neer.
- `pnpm typecheck` toetst AC-8 (de `@ts-expect-error`-regels); `pnpm test:unit` toetst AC-1 t/m AC-9.
- CI (`pnpm pr:verify <nr>`) toetst `pnpm test:db` en `pnpm ui:check`: bestaande routes en de echte app starten nog.

## Open vragen

- **OV-1 ✅ besloten** — Een eerste segment dat een parameter of `*` is, weigeren? Ja: zo'n route vangt ook `/health` of `/auth/x` en wordt dan door core overschaduwd, of andersom. Geen bestaande route doet het.
- **OV-2 ✅ besloten** — De gereserveerde lijst ook toepassen als `ready`, `devLogin` of `files.devRoute` ontbreekt? Ja: anders werkt een route lokaal anders dan in productie.
- **OV-3 ✅ besloten** — `ctx.audit` in GET afdwingen met het type, of met een fout bij het maken van de route? Met het type, zoals de opdracht als eerste keus vraagt; de context bij het uitvoeren volgt het type (geen sleutel `audit`).
