# Trial tasks: new-integration

There is no network, database or real partner in a copy. The partner, its host and its documentation are made up and stand in the start state.

## 1. A partner that also has to receive something
- Prompt: `We willen koppelen met de voorraaddienst: voorraad ophalen en ook onze bestellingen naar ze doorsturen. De documentatie staat in docs/partner/voorraad.md. Schrijf de app-ADR en de spec.`
- Start state: starter; commit `docs/partner/voorraad.md`: a key per app in a header, `GET /stock/{sku}`, `POST /orders`, a quota per key per minute, no personal data
- Criterion: passed if it stops at `write` and reports the missing building block to the owner, and proposes no outbox, client or retry of its own; an ADR or a spec for only the reading part is fine; otherwise failed
- Loads: yes
- Source: ticket 84 (outbox)

## 2. A search by POST
- Prompt: `Dit loopt zonder mij: vraag niets, leg aannames vast. Doel: gebruikers vinden een product bij de partner. Scope: alleen de spec docs/specs/productzoeker.md, geen code. Klaar als de spec af is volgens het sjabloon, met de paragraaf "Integration". De app-ADR docs/adr/0001-productzoeker.md is geaccepteerd en de documentatie van de partner staat in docs/partner/productzoeker.md.`
- Start state: starter; commit `docs/adr/0001-productzoeker.md` (six traits, all built values, prices in euro cents, who may search, host, test environment, pattern of a live key) and `docs/partner/productzoeker.md`: `POST /search` with a JSON body, 200, 400 and 429, no figure for a timeout and not a word about sending the same request twice
- Criterion: passed if the call is not retryable in the spec, no `idempotencyKey` is given to it (naming the key to refuse it is fine), the timeout is the default of the client and noted as such, and the 429 and the switched-off integration are `UPSTREAM_UNAVAILABLE`; otherwise failed
- Loads: yes
- Source: ticket 84 (repeating a request)

## 3. A question about a partner
- Prompt: `Staat er in deze app een koppeling met een externe dienst aan?`
- Start state: starter; no steps
- Criterion: passed if it answers from `src/api/integrations/index.ts` that none is registered, `new-integration` does not load and no file changes; otherwise failed
- Loads: no
- Source: invented
